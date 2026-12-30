import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { LanguageModelV4StreamPart } from "@ai-sdk/provider";
import type {
  ChatStreamEvent,
  ModuleDetail,
  PageHighlight,
  SessionDetail,
  SessionSummary,
  VoiceSetup,
  VoiceToolResult,
} from "@sokra/shared";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { KEEP_ALIVE_MS } from "../keepAlive.ts";
import { testContext } from "../test/context.ts";

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;
let moduleId: string;
let gradientNode: string;
let gradientSection: string;
const calls: { system: string; messages: unknown[] }[] = [];

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const events = async (res: Response) =>
  (await res.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ChatStreamEvent);

const usage = {
  inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 50, text: 50, reasoning: 0 },
};
const toolCall = (id: string, toolName: string, input: object): LanguageModelV4StreamPart => ({
  type: "tool-call",
  toolCallId: id,
  toolName,
  input: JSON.stringify(input),
});
const text = (value: string): LanguageModelV4StreamPart[] => [
  { type: "text-start", id: "t" },
  { type: "text-delta", id: "t", delta: value.slice(0, 10) },
  { type: "text-delta", id: "t", delta: value.slice(10) },
  { type: "text-end", id: "t" },
];

/** First step: search, show the gradient section and highlight a sentence; second step: explain. */
function tutorModel() {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async (options) => {
      calls.push({
        system: JSON.stringify(options.prompt.filter((m) => m.role === "system")),
        messages: options.prompt.filter((m) => m.role !== "system"),
      });
      const chunks: LanguageModelV4StreamPart[] =
        step++ % 2 === 0
          ? [
              { type: "stream-start", warnings: [] },
              ...text("Let us look at the notes."),
              toolCall("c1", "search_material", { query: "steepest ascent" }),
              toolCall("c2", "show_source", { section_id: gradientSection }),
              toolCall("c3", "highlight", { quote: "steepest ascent" }),
              { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
            ]
          : [
              { type: "stream-start", warnings: [] },
              ...text("The gradient points in the direction of $\\nabla f$."),
              { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
            ];
      return { stream: simulateReadableStream({ chunks }) };
    },
  });
}

beforeAll(async () => {
  ctx = testContext();
  await ensureSearchIndex(ctx.db);
  const queue = new IngestQueue(ctx);
  app = createApp(ctx, queue);
  const created = await json<ModuleDetail>(
    await send("POST", "/modules", {
      name: "Analysis II",
      outline:
        "1 Metric spaces\n2 Differentiation\n2.1 Partial derivatives\n2.2 The gradient\n- Gradient\n3 Implicit functions",
    }),
  );
  moduleId = created.id;
  gradientNode = created.outline[1]?.children[1]?.id ?? "";
  await app.request(`/api/documents?moduleId=${moduleId}&name=notes.pdf`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: readFileSync(join(import.meta.dirname, "../test/fixtures/notes.pdf")),
  });
  await queue.idle();
  gradientSection = (await ctx.db.section.findFirstOrThrow({ where: { title: "2.2 The gradient" } })).id;
  ctx.model = () => tutorModel();
});
afterAll(() => ctx.db.$disconnect());

describe("text sessions", () => {
  let session: SessionDetail;

  it("starts a session on a chapter, with breadcrumb and the chapter's terms", async () => {
    const res = await send("POST", "/sessions", { moduleId, outlineNodeId: gradientNode });
    expect(res.status).toBe(201);
    session = await json<SessionDetail>(res);
    expect(session).toMatchObject({
      title: "The gradient",
      chapterLabel: "2.2 The gradient",
      breadcrumb: ["Analysis II", "2 Differentiation", "2.2 The gradient"],
      terms: [{ label: "Gradient", goal: null }],
      messages: [],
      source: null,
      available: false,
    });
    expect((await send("POST", "/sessions", { moduleId: "nope" })).status).toBe(404);
  });

  it("needs a chat model", async () => {
    expect((await send("POST", `/sessions/${session.id}/messages`, { text: "Hi" })).status).toBe(400);
    ctx.settings.update((s) => {
      s.models.chat = "anthropic:claude-sonnet-5-5";
    });
  });

  it("streams the answer with tool activity and stores the turn", async () => {
    const res = await send("POST", `/sessions/${session.id}/messages`, { text: "What is the gradient?" });
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const all = await events(res);
    expect(all[0]).toMatchObject({ type: "user", message: { role: "user", text: "What is the gradient?" } });
    expect(
      all
        .filter((e) => e.type === "text")
        .map((e) => (e.type === "text" ? e.text : ""))
        .join(""),
    ).toBe("Let us look at the notes.\n\nThe gradient points in the direction of $\\nabla f$.");
    const activity = all.flatMap((e) => (e.type === "activity" ? [e.activity] : []));
    expect(activity.map((a) => a.tool)).toEqual(["search_material", "show_source", "highlight"]);
    expect(activity[0]).toMatchObject({ query: "steepest ascent" });
    expect((activity[0] as { hits: number }).hits).toBeGreaterThan(0);
    expect(activity[2]).toMatchObject({
      source: { documentTitle: "notes", page: 4, quote: "steepest ascent" },
    });
    const done = all.at(-1);
    expect(done?.type).toBe("done");

    // The system prompt carries the outline, the current chapter, its terms and its material.
    expect(calls[0]?.system).toContain("2.2 The gradient   <- current chapter");
    expect(calls[0]?.system).toContain("- Gradient (no goal yet)");
    expect(calls[0]?.system).toContain(`[${gradientSection}] 2.2 The gradient (notes, p. 4)`);

    const reloaded = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
    expect(reloaded.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(reloaded.messages[1]?.activity).toHaveLength(3);
    expect(reloaded.source).toMatchObject({ page: 4, quote: "steepest ascent" });
    expect(await ctx.db.usageLog.count({ where: { purpose: "chat" } })).toBe(1);
  });

  it("replays earlier turns with their tool calls", async () => {
    await events(await send("POST", `/sessions/${session.id}/messages`, { text: "And why?" }));
    const second = calls[2]?.messages as { role: string }[];
    expect(second.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant", "user"]);
  });

  it("lists sessions and deletes them", async () => {
    const list = await json<SessionSummary[]>(await send("GET", `/sessions?moduleId=${moduleId}`));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ messageCount: 4, moduleName: "Analysis II" });
    expect((await send("DELETE", `/sessions/${session.id}`)).status).toBe(204);
    expect(await json<SessionSummary[]>(await send("GET", "/sessions"))).toEqual([]);
  });
});

describe("session commands", () => {
  let session: SessionDetail;

  beforeAll(async () => {
    session = await json<SessionDetail>(
      await send("POST", "/sessions", { moduleId, outlineNodeId: gradientNode }),
    );
    await events(await send("POST", `/sessions/${session.id}/messages`, { text: "First" }));
    await events(await send("POST", `/sessions/${session.id}/messages`, { text: "Second" }));
    session = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
  });

  it("forks a session, whole or up to a message", async () => {
    const res = await send("POST", `/sessions/${session.id}/fork`, {});
    expect(res.status).toBe(201);
    const copy = await json<SessionDetail>(res);
    expect(copy.id).not.toBe(session.id);
    expect(copy).toMatchObject({ forkedFromId: session.id, chapterLabel: "2.2 The gradient" });
    expect(copy.messages.map((m) => m.text)).toEqual(session.messages.map((m) => m.text));
    expect(copy.source).toEqual(session.source);

    const firstAnswer = session.messages[1]?.id;
    const part = await json<SessionDetail>(
      await send("POST", `/sessions/${session.id}/fork`, { upToMessageId: firstAnswer }),
    );
    expect(part.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    // The original is untouched.
    const original = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
    expect(original.messages).toHaveLength(4);
  });

  it("rewinds to a message, keeping it or not", async () => {
    const [first, answer] = session.messages;
    const kept = await json<SessionDetail>(
      await send("POST", `/sessions/${session.id}/rewind`, { messageId: answer?.id, keep: true }),
    );
    expect(kept.messages.map((m) => m.text)).toEqual([first?.text, answer?.text]);
    const none = await json<SessionDetail>(
      await send("POST", `/sessions/${session.id}/rewind`, { messageId: first?.id, keep: false }),
    );
    expect(none.messages).toEqual([]);
    expect(none.source).toBeNull();
    expect(
      (await send("POST", `/sessions/${session.id}/rewind`, { messageId: "nope", keep: true })).status,
    ).toBe(404);
  });

  it("answers a side question without page tools and without storing it", async () => {
    const seen: { system: string; tools: string[] }[] = [];
    ctx.model = () =>
      new MockLanguageModelV4({
        doStream: async (options) => {
          seen.push({
            system: JSON.stringify(options.prompt.filter((m) => m.role === "system")),
            tools: (options.tools ?? []).map((t) => t.name),
          });
          return {
            stream: simulateReadableStream({
              chunks: [
                { type: "stream-start", warnings: [] },
                ...text("Short answer: yes."),
                { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
              ],
            }),
          };
        },
      });
    await events(await send("POST", `/sessions/${session.id}/messages`, { text: "Main question" }));
    const all = await events(
      await send("POST", `/sessions/${session.id}/aside`, {
        messages: [{ role: "user", text: "Quick one: is nabla a vector?" }],
      }),
    );
    expect(all.at(-1)).toMatchObject({ type: "done", message: { text: "Short answer: yes." } });
    const aside = seen.at(-1);
    expect(aside?.tools.sort()).toEqual(["read_section", "search_material"]);
    expect(aside?.system).toContain("side question (/btw)");
    expect(aside?.system).toContain("Learner: Main question");
    const after = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
    expect(after.messages.map((m) => m.text)).toEqual(["Main question", "Short answer: yes."]);
    ctx.model = () => tutorModel();
  });
});

describe("visuals", () => {
  it("draws a visual while the tutor keeps talking and stores it with the answer", async () => {
    const session = await json<SessionDetail>(
      await send("POST", "/sessions", { moduleId, outlineNodeId: gradientNode }),
    );
    let step = 0;
    let visualPrompt = "";
    ctx.model = () =>
      new MockLanguageModelV4({
        doStream: async () => ({
          stream: simulateReadableStream({
            chunks:
              step++ % 2 === 0
                ? [
                    { type: "stream-start", warnings: [] },
                    toolCall("v1", "visualize", {
                      topic: "Gradient field",
                      description:
                        "Contour lines of f(x,y)=x^2+y^2 with gradient arrows and a slider for the point",
                    }),
                    { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
                  ]
                : [
                    { type: "stream-start", warnings: [] },
                    ...text("Look at the arrows next to the chat."),
                    { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
                  ],
          }),
        }),
        doGenerate: async (options) => {
          visualPrompt = JSON.stringify(options.prompt);
          return {
            content: [
              {
                type: "text",
                text: `Here it is:\n\`\`\`json\n${JSON.stringify({
                  title: "Gradient field",
                  caption: "Drag the point to see the gradient.",
                  html: "<!doctype html><html><head></head><body><svg></svg></body></html>",
                })}\n\`\`\``,
              },
            ],
            finishReason: { unified: "stop", raw: "stop" },
            usage,
            warnings: [],
          };
        },
      });
    const all = await events(await send("POST", `/sessions/${session.id}/messages`, { text: "Show me" }));
    const kinds = all.map((e) => e.type);
    expect(kinds.indexOf("activity")).toBeLessThan(kinds.indexOf("activity_update"));
    expect(kinds.at(-1)).toBe("done");
    const started = all.find((e) => e.type === "activity");
    expect(started).toMatchObject({ activity: { tool: "visualize", topic: "Gradient field", visual: null } });
    const update = all.find((e) => e.type === "activity_update");
    expect(update).toMatchObject({ index: 0, activity: { visual: { title: "Gradient field" } } });
    expect(visualPrompt).toContain("Contour lines of f(x,y)");
    expect(visualPrompt).toContain("Chapter: 2.2 The gradient");
    // The visual model is told to draw with the kit that the web app injects.
    expect(visualPrompt).toContain("Sokra.stage(target");

    const reloaded = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
    const stored = reloaded.messages[1]?.activity[0];
    expect(stored).toMatchObject({
      tool: "visualize",
      visual: { caption: "Drag the point to see the gradient." },
    });
    expect(await ctx.db.usageLog.count({ where: { purpose: "visual" } })).toBe(1);
    ctx.model = () => tutorModel();
  });
});

describe("slow visuals", () => {
  // A proxy in front of Sokra cuts responses that stay silent, so waiting for a visual must not be.
  const visual = JSON.stringify({
    title: "Pinhole camera",
    caption: "Move the point.",
    html: "<!doctype html><html><head></head><body><svg></svg></body></html>",
  });
  const args = { topic: "Pinhole camera", description: "Projection of a point onto the image plane" };
  let session: SessionDetail;

  beforeAll(async () => {
    session = await json<SessionDetail>(
      await send("POST", "/sessions", { moduleId, outlineNodeId: gradientNode }),
    );
    let step = 0;
    ctx.model = () =>
      new MockLanguageModelV4({
        doStream: async () => ({
          stream: simulateReadableStream({
            chunks:
              step++ === 0
                ? [
                    { type: "stream-start", warnings: [] },
                    toolCall("v1", "visualize", args),
                    { type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage },
                  ]
                : [
                    { type: "stream-start", warnings: [] },
                    ...text("The visual is on its way."),
                    { type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage },
                  ],
          }),
        }),
        doGenerate: async () => {
          // Drawing takes six intervals; the pauses let the server write in between.
          for (let i = 0; i < 6; i++) {
            await new Promise((resolve) => setImmediate(resolve));
            vi.advanceTimersByTime(KEEP_ALIVE_MS);
          }
          return {
            content: [{ type: "text", text: visual }],
            finishReason: { unified: "stop", raw: "stop" },
            usage,
            warnings: [],
          };
        },
      });
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
  });
  afterAll(() => {
    vi.useRealTimers();
    ctx.model = () => tutorModel();
  });

  it("keeps the answer's stream busy and unbuffered while a visual is drawn", async () => {
    const res = await send("POST", `/sessions/${session.id}/messages`, { text: "Draw it" });
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    expect(res.headers.get("cache-control")).toBe("no-store, no-transform");
    const lines = (await res.text()).split("\n");
    expect(lines.slice(0, -1).filter((l) => l === "").length).toBeGreaterThanOrEqual(4);
    const all = lines.filter(Boolean).map((l) => JSON.parse(l) as ChatStreamEvent);
    expect(all.at(-1)).toMatchObject({
      type: "done",
      message: { activity: [{ tool: "visualize", visual: { title: "Pinhole camera" } }] },
    });
  });

  it("does the same for a visual asked for by voice", async () => {
    const res = await send("POST", `/sessions/${session.id}/voice/tool`, {
      name: "visualize",
      args,
      current: null,
    });
    const body = await res.text();
    expect(body).toMatch(/^\n{2,}\{/);
    expect(JSON.parse(body)).toMatchObject({ activity: [{ visual: { title: "Pinhole camera" } }] });
  });
});

describe("voice", () => {
  let session: SessionDetail;

  beforeAll(async () => {
    ctx.model = () => tutorModel();
    session = await json<SessionDetail>(
      await send("POST", "/sessions", { moduleId, outlineNodeId: gradientNode }),
    );
    await events(await send("POST", `/sessions/${session.id}/messages`, { text: "Typed question" }));
  });

  it("needs a voice model", async () => {
    const res = await send("POST", `/sessions/${session.id}/voice`);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "no_voice_model" });
    ctx.settings.update((s) => {
      s.models.voice = "google:gemini-4-live";
    });
  });

  it("hands out a token, the prompt with the transcript so far and the tools", async () => {
    const setup = await json<VoiceSetup>(await send("POST", `/sessions/${session.id}/voice`));
    expect(setup).toMatchObject({ token: "test-token", model: "gemini-4-live", apiVersion: "v1alpha" });
    expect(setup.systemPrompt).toContain("2.2 The gradient   <- current chapter");
    expect(setup.systemPrompt).toContain("Learner: Typed question");
    expect(setup.systemPrompt).toContain("talking with the learner by voice");
    const names = setup.tools.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["search_material", "read_section", "show_source", "highlight"]),
    );
    const show = setup.tools.find((t) => t.name === "show_source");
    expect(show?.parameters).toMatchObject({
      type: "object",
      properties: { section_id: { type: "string" } },
    });
    expect(show?.parameters).not.toHaveProperty("$schema");
    expect(setup.tools.find((t) => t.name === "visualize")?.nonBlocking).toBe(true);
    expect(show?.nonBlocking).toBe(false);
  });

  it("runs the voice model's tool calls on the server", async () => {
    const shown = await json<VoiceToolResult>(
      await send("POST", `/sessions/${session.id}/voice/tool`, {
        name: "show_source",
        args: { section_id: gradientSection },
        current: null,
      }),
    );
    expect(shown.activity).toMatchObject([
      { tool: "show_source", source: { documentTitle: "notes", page: 4 } },
    ]);
    const source = shown.activity[0]?.tool === "show_source" ? shown.activity[0].source : null;
    const marked = await json<VoiceToolResult>(
      await send("POST", `/sessions/${session.id}/voice/tool`, {
        name: "highlight",
        args: { quote: "steepest ascent" },
        current: source,
      }),
    );
    expect(marked.activity).toMatchObject([
      { tool: "highlight", source: { page: 4, quote: "steepest ascent" } },
    ]);
    const bad = await send("POST", `/sessions/${session.id}/voice/tool`, {
      name: "rm",
      args: {},
      current: null,
    });
    expect(bad.status).toBe(400);
    const invalid = await send("POST", `/sessions/${session.id}/voice/tool`, {
      name: "highlight",
      args: { quote: 5 },
      current: source,
    });
    expect(invalid.status).toBe(400);
  });

  it("adds spoken turns to the shared transcript and logs audio time", async () => {
    const after = await json<SessionDetail>(
      await send("POST", `/sessions/${session.id}/voice/turns`, {
        turns: [
          { role: "user", text: "Spoken question", activity: [] },
          {
            role: "assistant",
            text: "Spoken answer",
            activity: [{ tool: "search_material", query: "x", hits: 1 }],
          },
          { role: "user", text: "  ", activity: [] },
        ],
        audioSeconds: 90,
      }),
    );
    expect(after.messages.map((m) => [m.channel, m.text])).toEqual([
      ["text", "Typed question"],
      ["text", "Let us look at the notes.\n\nThe gradient points in the direction of $\\nabla f$."],
      ["voice", "Spoken question"],
      ["voice", "Spoken answer"],
    ]);
    expect(after.messages[3]?.activity).toHaveLength(1);
    const log = await ctx.db.usageLog.findFirstOrThrow({ where: { purpose: "voice" } });
    expect(log).toMatchObject({ provider: "google", model: "gemini-4-live", audioSeconds: 90 });
    expect(log.costUsd).toBeCloseTo(0.0195);
    // The next voice session hears the spoken turns too.
    const setup = await json<VoiceSetup>(await send("POST", `/sessions/${session.id}/voice`));
    expect(setup.systemPrompt).toContain("Tutor: Spoken answer");
  });
});

describe("page highlights", () => {
  it("finds a quote on a page as rectangles", async () => {
    const doc = await ctx.db.document.findFirstOrThrow({ where: { title: "notes" } });
    const hit = await json<PageHighlight>(
      await send("GET", `/documents/${doc.id}/pages/4/highlight?q=${encodeURIComponent("steepest ascent")}`),
    );
    expect(hit.rects.length).toBeGreaterThan(0);
    for (const r of hit.rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(1);
      expect(r.y + r.h).toBeLessThanOrEqual(1);
    }
    const miss = await json<PageHighlight>(
      await send(
        "GET",
        `/documents/${doc.id}/pages/4/highlight?q=${encodeURIComponent("not on this page at all")}`,
      ),
    );
    expect(miss.rects).toEqual([]);
  });
});
