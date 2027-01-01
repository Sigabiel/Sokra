import type { SessionDetail } from "@sokra/shared";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it } from "vitest";
import { PriceCatalog } from "../ai/catalog.ts";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { EXAMPLE_LECTURE_MODULE_ID, seedExample } from "../seed.ts";
import { testContext } from "../test/context.ts";
import { replayed, sessionHistory } from "./history.ts";
import { tutorContext } from "./tutor.ts";
import { voiceSystemPrompt } from "./voice.ts";

const ANSWER = {
  understood: ["Why the gradient is subtracted"],
  shaky: ["What $L$ says"],
  open: "Which step sizes are safe?",
  notes: "Uses the parabola example.",
};

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;
let sessionId: string;
let prompts: string[];
let answers: string[];

const send = async (method: string, path: string, body?: unknown) => {
  const res = await app.request(`/api/sessions/${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as SessionDetail & { error?: string } };
};

/** A question and an answer for which the tutor read `read` characters of material. */
async function turn(n: number, read = 8000) {
  const at = (s: number) => new Date(Date.UTC(2027, 0, 1, 10, n, s));
  const call = {
    type: "tool-call",
    toolCallId: `c${n}`,
    toolName: "read_section",
    input: { section_id: "x" },
  };
  const output = { type: "text", value: "m".repeat(read) };
  await ctx.db.message.create({
    data: { sessionId, role: "user", text: `Question ${n}`, createdAt: at(0), deviceId: ctx.deviceId },
  });
  await ctx.db.message.create({
    data: {
      sessionId,
      role: "assistant",
      text: `Answer ${n}`,
      createdAt: at(1),
      deviceId: ctx.deviceId,
      parts: {
        activity: [{ tool: "read_section", title: `Section ${n}`, documentTitle: "Notes", page: n }],
        messages: [
          { role: "assistant", content: [call] },
          {
            role: "tool",
            content: [{ type: "tool-result", toolCallId: `c${n}`, toolName: "read_section", output }],
          },
          { role: "assistant", content: [{ type: "text", text: `Answer ${n}` }] },
        ],
      },
    },
  });
}

const stored = () =>
  ctx.db.message.findMany({ where: { sessionId, deletedAt: null }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  ctx = testContext();
  await seedExample(ctx);
  ctx.settings.update((s) => {
    s.models.chat = "anthropic:claude-sonnet-5-5";
  });
  prompts = [];
  answers = [JSON.stringify(ANSWER)];
  ctx.model = () =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        prompts.push(JSON.stringify(options.prompt));
        return {
          content: [{ type: "text", text: answers.shift() ?? JSON.stringify(ANSWER) }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 100, text: 100, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
  app = createApp(ctx, new IngestQueue(ctx));
  const session = await ctx.db.session.create({
    data: { title: "Test", moduleId: EXAMPLE_LECTURE_MODULE_ID, deviceId: ctx.deviceId },
  });
  sessionId = session.id;
});

describe("session context", () => {
  it("splits what the tutor carries and measures it against the working budget", async () => {
    for (let n = 1; n <= 4; n++) await turn(n);
    const { context } = (await send("GET", sessionId)).body;
    expect(context).toMatchObject({
      budget: 50_000,
      model: "claude-sonnet-5-5",
      modelLimit: null,
      lastAnswer: null,
      costUsd: null,
      compactedAt: null,
      canCompact: true,
    });
    expect(context.parts.material).toBeGreaterThan((4 * 8000) / 3.5);
    expect(context.parts.material).toBeLessThan((4 * 8300) / 3.5);
    expect(context.parts.rules).toBeGreaterThan(500);
    expect(context.parts.state).toBe(0);
    const { material, state, talk, rules } = context.parts;
    expect(context.used).toBe(material + state + talk + rules);
    expect(context.percent).toBe(Math.round((context.used / 50_000) * 100));
  });

  it("uses a share of the window for small models", async () => {
    const prices = new PriceCatalog(ctx.dataDir, (async () =>
      Response.json({
        anthropic: { models: { "claude-sonnet-5-5": { limit: { context: 20_000 } } } },
      })) as typeof fetch);
    await prices.refresh();
    ctx.prices = prices;
    app = createApp(ctx, new IngestQueue(ctx));
    expect((await send("GET", sessionId)).body.context).toMatchObject({ modelLimit: 20_000, budget: 12_000 });
  });

  it("has nothing to compact in a short session", async () => {
    await turn(1, 100);
    expect((await send("GET", sessionId)).body.context.canCompact).toBe(false);
    expect(await send("POST", `${sessionId}/compact`)).toMatchObject({
      status: 400,
      body: { error: "nothing_to_compact" },
    });
    expect(prompts).toHaveLength(0);
  });

  it("can be compacted after one answer for which the tutor read a lot", async () => {
    await turn(1);
    expect((await send("GET", sessionId)).body.context.canCompact).toBe(true);
    const { body } = await send("POST", `${sessionId}/compact`);
    expect(body.context).toMatchObject({ canCompact: false, parts: { material: 0 } });
    expect(sessionHistory(await stored()).messages.map((m) => m.text)).toEqual(["Question 1", "Answer 1"]);
  });

  it("leaves out the oldest messages when a session is far past the budget", async () => {
    for (let n = 1; n <= 30; n++) await turn(n, 20_000);
    const context = await tutorContext(ctx, { moduleId: EXAMPLE_LECTURE_MODULE_ID, outlineNodeId: null });
    const messages = replayed(ctx, context, await stored());
    expect(messages[0]?.role).toBe("user");
    const size = JSON.stringify(messages).length / 3.5;
    expect(size).toBeLessThan(100_000);
    expect(size).toBeGreaterThan(70_000);
    expect(JSON.stringify(messages.at(-1))).toContain("Answer 30");
  });
});

describe("compacting", () => {
  it("replaces the earlier part with a summary and keeps the last messages as text", async () => {
    for (let n = 1; n <= 10; n++) await turn(n);
    const before = (await send("GET", sessionId)).body;
    const { status, body } = await send("POST", `${sessionId}/compact`);
    expect(status).toBe(200);

    // Everything stays in the chat; the card follows the last message.
    expect(body.messages).toHaveLength(20);
    const card = body.messages.at(-1)?.compaction;
    expect(card).toMatchObject({
      understood: ANSWER.understood,
      shaky: ANSWER.shaky,
      open: ANSWER.open,
      from: before.context.percent,
      to: body.context.percent,
    });
    expect(card).not.toHaveProperty("notes");
    expect(body.context.percent).toBeLessThan(before.context.percent / 2);
    expect(body.context.parts.material).toBe(0);
    expect(body.context.parts.state).toBeGreaterThan(0);
    expect(body.context).toMatchObject({ canCompact: false, compactedAt: card?.at });
    expect(body.context.costUsd).toBeGreaterThan(0);

    // The model saw the conversation and the pages, not the text of the material.
    expect(prompts[0]).toContain("Learner: Question 1");
    expect(prompts[0]).toContain(JSON.stringify('[read "Section 3"').slice(1, -1));
    expect(prompts[0]).not.toContain("mmmm");

    await turn(11);
    const history = sessionHistory(await stored());
    expect(history.earlier).toContain("Uses the parabola example.");
    expect(history.messages.map((m) => m.text)).toEqual(
      [8, 9, 10, 11].flatMap((n) => [`Question ${n}`, `Answer ${n}`]),
    );
    const context = await tutorContext(ctx, { moduleId: EXAMPLE_LECTURE_MODULE_ID, outlineNodeId: null });
    const sent = JSON.stringify(replayed(ctx, context, history.messages));
    expect(sent.match(/tool-result/g)).toHaveLength(1);
    const voice = voiceSystemPrompt(ctx, context, await stored());
    expect(voice).toContain("Why the gradient is subtracted");
    expect(voice).not.toContain("Question 7");
  });

  it("builds on the previous summary", async () => {
    for (let n = 1; n <= 4; n++) await turn(n);
    await send("POST", `${sessionId}/compact`);
    for (let n = 5; n <= 8; n++) await turn(n);
    answers = [JSON.stringify({ ...ANSWER, shaky: [] })];
    const { body } = await send("POST", `${sessionId}/compact`);
    expect(body.messages.filter((m) => m.compaction)).toHaveLength(2);
    expect(prompts[1]).toContain("Summary so far");
    expect(prompts[1]).toContain("Question 5");
    expect(prompts[1]).not.toContain("Question 4");
    expect(sessionHistory(await stored()).earlier).toContain("Still shaky:\n- (none)");
  });

  it("is undone by rewinding behind it and taken along by a fork", async () => {
    for (let n = 1; n <= 4; n++) await turn(n);
    const { body } = await send("POST", `${sessionId}/compact`);
    const fork = (await send("POST", `${sessionId}/fork`, {})).body;
    expect(fork.context.compactedAt).toBe(body.context.compactedAt);
    const rewound = await send("POST", `${sessionId}/rewind`, {
      messageId: body.messages[5]?.id,
      keep: true,
    });
    expect(rewound.body.context).toMatchObject({ compactedAt: null });
    expect(rewound.body.context.parts.material).toBeGreaterThan(0);
  });

  it("asks once more when the answer is unreadable, and changes nothing if that fails too", async () => {
    for (let n = 1; n <= 4; n++) await turn(n);
    answers = ["Sure!", "{}"];
    expect(await send("POST", `${sessionId}/compact`)).toMatchObject({
      status: 502,
      body: { error: "compact_failed" },
    });
    expect((await send("GET", sessionId)).body.context.compactedAt).toBeNull();
    answers = ["Sure!", JSON.stringify(ANSWER)];
    expect((await send("POST", `${sessionId}/compact`)).status).toBe(200);
  });

  it("runs once when it is asked for twice at the same time", async () => {
    for (let n = 1; n <= 4; n++) await turn(n);
    const both = await Promise.all([
      send("POST", `${sessionId}/compact`),
      send("POST", `${sessionId}/compact`),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(prompts).toHaveLength(1);
  });
});
