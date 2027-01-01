import { createAnthropic } from "@ai-sdk/anthropic";
import { expect, it } from "vitest";
import { testContext } from "../test/context.ts";
import { EMPTY_BRIEF } from "./brief.ts";
import { RunLedger } from "./calls.ts";
import { runInterviewTurn } from "./interview.ts";

/** Answers like the Claude API does for models that always think: turning it off is an error. */
function claude(sent: { max_tokens: number; thinking?: { type: string } }[]) {
  const ctx = testContext();
  ctx.settings.update((s) => {
    s.models.chat = "anthropic:claude-opus-5-6";
    s.models.agent = "anthropic:claude-opus-5-6";
  });
  const fetchFn: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    sent.push(body);
    if (body.thinking?.type === "disabled")
      return Response.json(
        { type: "error", error: { type: "invalid_request_error", message: "thinking cannot be disabled" } },
        { status: 400 },
      );
    return Response.json({
      id: "m",
      type: "message",
      role: "assistant",
      model: "claude-opus-5-6",
      content: [{ type: "text", text: "OK" }],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  };
  ctx.model = () => createAnthropic({ apiKey: "test", fetch: fetchFn })("claude-opus-5-6");
  return ctx;
}

it("research agents work with Claude models that always think", async () => {
  const sent: Parameters<typeof claude>[0] = [];
  const ctx = claude(sent);
  const run = await ctx.db.researchRun.create({
    data: {
      brief: {},
      budgetUsd: 1,
      deviceId: ctx.deviceId,
      session: { create: { title: "Git", kind: "interview", deviceId: ctx.deviceId } },
    },
  });
  const ledger = new RunLedger(ctx, run.id, 1, 0, new AbortController().signal);
  const { text } = await ledger.generate(null, { prompt: "Hi", maxOutputTokens: 4000 });
  expect(text).toBe("OK");
  expect(sent).toMatchObject([{ max_tokens: 8000, thinking: { type: "adaptive" } }]);
  await ctx.db.$disconnect();
});

it("the research interview works with them too", async () => {
  const sent: Parameters<typeof claude>[0] = [];
  const ctx = claude(sent);
  const { text } = await runInterviewTurn(ctx, {
    brief: { ...EMPTY_BRIEF, topic: "Git" },
    history: [{ role: "user", content: "Hi" }],
  });
  expect(text).toBe("OK");
  expect(sent).toMatchObject([{ thinking: { type: "adaptive" } }]);
  await ctx.db.$disconnect();
});
