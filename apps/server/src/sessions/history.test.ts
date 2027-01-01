import { createAnthropic } from "@ai-sdk/anthropic";
import type { ModelMessage } from "ai";
import { beforeAll, describe, expect, it } from "vitest";
import { EXAMPLE_LECTURE_MODULE_ID, seedExample } from "../seed.ts";
import { testContext } from "../test/context.ts";
import { historyMessages, runTutorTurn, tutorContext } from "./tutor.ts";

const stored = (provider: string): ModelMessage[] => [
  {
    role: "assistant",
    content: [
      { type: "reasoning", text: "", providerOptions: { [provider]: { signature: "s1" } } },
      { type: "tool-call", toolCallId: "c1", toolName: "read_section", input: { section_id: "x" } },
    ],
  },
  {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId: "c1",
        toolName: "read_section",
        output: { type: "text", value: "…" },
      },
    ],
  },
  {
    role: "assistant",
    content: [
      { type: "reasoning", text: "", providerOptions: { [provider]: { signature: "s2" } } },
      { type: "text", text: "Answer" },
    ],
  },
];
const transcript = (messages: ModelMessage[]) => [
  { role: "user", text: "Question", parts: null },
  { role: "assistant", text: "Answer", parts: { messages } },
  { role: "user", text: "Next", parts: null },
];
const types = (messages: ModelMessage[]) =>
  messages.map((m) => (typeof m.content === "string" ? "text" : m.content.map((p) => p.type).join("+")));

describe("historyMessages", () => {
  it("leaves out Claude's thinking and keeps tool calls, results and text", () => {
    expect(types(historyMessages(transcript(stored("anthropic"))))).toEqual([
      "text",
      "tool-call",
      "tool-result",
      "text",
      "text",
    ]);
  });

  it("keeps the reasoning of other providers", () => {
    expect(types(historyMessages(transcript(stored("openai"))))).toEqual([
      "text",
      "reasoning+tool-call",
      "tool-result",
      "reasoning+text",
      "text",
    ]);
  });

  it("drops a message that held nothing but thinking", () => {
    const only: ModelMessage = {
      role: "assistant",
      content: [{ type: "reasoning", text: "", providerOptions: { anthropic: { signature: "s" } } }],
    };
    expect(types(historyMessages(transcript([only])))).toEqual(["text", "text"]);
  });
});

/** A Claude API stand-in: thinks, then alternates between a tool call and an answer. */
function fakeClaude(requests: { messages: { content: { type: string }[] }[] }[]): typeof fetch {
  return async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)));
    const n = requests.length;
    const calls = n % 2 === 1;
    const events = [
      {
        type: "message_start",
        message: {
          id: `m${n}`,
          type: "message",
          role: "assistant",
          model: "claude-opus-5-6",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "thinking", thinking: "", signature: "" },
      },
      { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: `sig${n}` } },
      { type: "content_block_stop", index: 0 },
      {
        type: "content_block_start",
        index: 1,
        content_block: calls
          ? { type: "tool_use", id: `tu${n}`, name: "read_section", input: {} }
          : { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 1,
        delta: calls
          ? { type: "input_json_delta", partial_json: '{"section_id":"none"}' }
          : { type: "text_delta", text: `Answer ${n}` },
      },
      { type: "content_block_stop", index: 1 },
      {
        type: "message_delta",
        delta: { stop_reason: calls ? "tool_use" : "end_turn", stop_sequence: null },
        usage: { output_tokens: 5 },
      },
      { type: "message_stop" },
    ];
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
      headers: { "content-type": "text/event-stream" },
    });
  };
}

describe("a tutor turn with Claude", () => {
  const ctx = testContext();
  beforeAll(async () => {
    await seedExample(ctx);
    ctx.settings.update((s) => {
      s.models.chat = "anthropic:claude-opus-5-6";
    });
  });

  it("sends thinking back within a turn, but not in the next one", async () => {
    const requests: Parameters<typeof fakeClaude>[0] = [];
    ctx.model = () => createAnthropic({ apiKey: "test", fetch: fakeClaude(requests) })("claude-opus-5-6");
    const context = await tutorContext(ctx, { moduleId: EXAMPLE_LECTURE_MODULE_ID, outlineNodeId: null });
    const question = { role: "user", text: "Question", parts: null };
    const run = (messages: Parameters<typeof historyMessages>[0]) =>
      runTutorTurn(ctx, { context, history: historyMessages(messages), current: null }, () => {});
    const first = await run([question]);
    // Stored as JSON, like the route does.
    const parts = JSON.parse(JSON.stringify({ messages: first.messages }));
    await run([question, { role: "assistant", text: first.text, parts }, question]);

    const thinking = requests.map(
      (r) => r.messages.flatMap((m) => m.content).filter((p) => p.type === "thinking").length,
    );
    expect(thinking).toEqual([0, 1, 0, 1]);
    expect(requests[2]?.messages.flatMap((m) => m.content.map((p) => p.type))).toEqual([
      "text",
      "tool_use",
      "tool_result",
      "text",
      "text",
    ]);
  });
});
