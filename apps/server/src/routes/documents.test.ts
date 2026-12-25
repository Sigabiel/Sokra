import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DocumentDetail, DocumentSummary, ModuleDetail, SearchHit } from "@sokra/shared";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { SectionLinker } from "../ingest/relink.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";
import { moduleRoutes } from "./modules.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "../test/fixtures", name));

let ctx: ReturnType<typeof testContext>;
let queue: IngestQueue;
let app: ReturnType<typeof createApp>;
let moduleId: string;

const json = async <T>(res: Response) => (await res.json()) as T;
const upload = (name: string, query: string) =>
  app.request(`/api/documents?${query}&name=${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "content-type": "application/pdf" },
    body: fixture(name),
  });

beforeAll(async () => {
  ctx = testContext();
  await ensureSearchIndex(ctx.db);
  queue = new IngestQueue(ctx);
  app = createApp(ctx, queue);
  const created = await app.request("/api/modules", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Analysis II",
      outline:
        "1 Metric spaces\n2 Differentiation in ℝⁿ\n2.1 Partial derivatives\n2.2 The gradient\n3 Implicit functions",
    }),
  });
  moduleId = (await json<ModuleDetail>(created)).id;
});
afterAll(() => ctx.db.$disconnect());

describe("indexing a script", () => {
  let doc: DocumentSummary;

  it("accepts a PDF upload and queues it", async () => {
    const res = await upload("notes.pdf", `moduleId=${moduleId}`);
    expect(res.status).toBe(201);
    doc = await json<DocumentSummary>(res);
    expect(doc).toMatchObject({ title: "notes", moduleId, moduleName: "Analysis II" });
    await queue.idle();
  });

  it("reads text, renders pages and builds sections linked to the outline", async () => {
    const detail = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    expect(detail).toMatchObject({ status: "ready", kind: "slides", pageCount: 5, progress: 5 });
    // Short pages: the fixture has little text per page, so it counts as slides without a vision model.
    expect(detail.visionPages).toBe(0);
    expect(detail.sections.map((s) => s.title)).toEqual([
      "notes",
      "1 Metric spaces",
      "2 Differentiation in Rn",
      "2.2 The gradient",
      "3 Implicit functions",
    ]);
    expect(detail.linkedSections).toBe(4);

    const page = await app.request(`/api/documents/${doc.id}/pages/2`);
    expect(page.headers.get("content-type")).toBe("image/png");
    expect((await page.arrayBuffer()).byteLength).toBeGreaterThan(1000);
    expect((await app.request(`/api/documents/${doc.id}/file`)).headers.get("content-type")).toBe(
      "application/pdf",
    );
  });

  it("finds sections by words, with marked snippets", async () => {
    const hits = await json<SearchHit[]>(await app.request(`/api/search?q=steepest%20asc`));
    expect(hits[0]).toMatchObject({ title: "2.2 The gradient", documentId: doc.id, pageStart: 4 });
    expect(hits[0]?.snippet).toContain("\u0002steepest\u0003");
    expect(await json<SearchHit[]>(await app.request(`/api/search?q=gradient&moduleId=other`))).toEqual([]);
  });

  it("lets the learner relink a section", async () => {
    const detail = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    const section = detail.sections[0];
    const module = await json<ModuleDetail>(await app.request(`/api/modules/${moduleId}`));
    const res = await app.request(`/api/sections/${section?.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ outlineNodeId: module.outline[0]?.id }),
    });
    expect(res.status).toBe(200);
    const after = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    expect(after.sections[0]?.outlineNodeId).toBe(module.outline[0]?.id);
  });

  it("marks a section as frame, which unlinks it and its slides, and refuses links while it is", async () => {
    const detail = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    const section = detail.sections[0];
    const patch = (body: object) =>
      app.request(`/api/sections/${section?.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await patch({ role: "frame" })).status).toBe(200);
    let after = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    expect(after.sections[0]).toMatchObject({ role: "frame", outlineNodeId: null });
    expect(after.sectionCount).toBe(detail.sectionCount - 1);

    const module = await json<ModuleDetail>(await app.request(`/api/modules/${moduleId}`));
    expect((await patch({ outlineNodeId: module.outline[0]?.id })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect((await patch({ role: "content" })).status).toBe(200);
    after = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    expect(after.sections[0]?.role).toBe("content");
  });

  it("does not index the same file twice in a module", async () => {
    const res = await upload("notes.pdf", `moduleId=${moduleId}`);
    expect(res.status).toBe(200);
    expect((await json<DocumentSummary>(res)).id).toBe(doc.id);
  });

  it("deletes a document with its sections and search entries", async () => {
    expect(
      (
        await app.request(`/api/documents/${doc.id}`, {
          method: "DELETE",
          headers: { "content-type": "application/json" },
        })
      ).status,
    ).toBe(204);
    expect((await app.request(`/api/documents/${doc.id}`)).status).toBe(404);
    expect(await json<SearchHit[]>(await app.request(`/api/search?q=steepest`))).toEqual([]);
    expect(await ctx.db.section.count({ where: { documentId: doc.id } })).toBe(0);
  });
});

describe("slides through the vision model", () => {
  it("transcribes every slide with the chosen vision model and logs the cost", async () => {
    ctx.settings.update((s) => {
      s.models.vision = "anthropic:claude-haiku-5-5";
    });
    const res = await upload("slides.pdf", "");
    const doc = await json<DocumentSummary>(res);
    await queue.idle();
    const detail = await json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
    expect(detail).toMatchObject({
      status: "ready",
      kind: "slides",
      pageCount: 3,
      visionPages: 3,
      moduleId: null,
    });
    // The mock model answers "OK" for every page; that text replaces the thin text layer.
    const pages = await ctx.db.documentPage.findMany({ where: { documentId: doc.id } });
    expect(pages.map((p) => [p.text, p.method])).toEqual([
      ["OK", "vision"],
      ["OK", "vision"],
      ["OK", "vision"],
    ]);
    expect(detail.sections).toHaveLength(3);
    expect(await ctx.db.usageLog.count({ where: { purpose: "ingestion" } })).toBe(3);
  });
});

describe("structuring a slide deck", () => {
  const tree = (d: DocumentDetail) =>
    d.sections.map((s) => `${s.parentId ? "  " : ""}${s.role === "frame" ? "[frame] " : ""}${s.title}`);
  const deck = async (moduleQuery: string) => {
    await ctx.db.document.updateMany({ where: { title: "deck" }, data: { deletedAt: new Date() } });
    const doc = await json<DocumentSummary>(await upload("deck.pdf", moduleQuery));
    await queue.idle();
    return json<DocumentDetail>(await app.request(`/api/documents/${doc.id}`));
  };

  it("marks frame slides by their titles when no text model is chosen", async () => {
    ctx.settings.update((s) => {
      s.models.vision = null;
      s.models.agent = null;
      s.models.chat = null;
    });
    const detail = await deck("");
    expect(tree(detail)).toEqual([
      "[frame] Light and materials",
      "[frame] Learning outcomes",
      "The BRDF",
      "Energy conservation",
      "Snell's law",
      "Total internal reflection",
      "[frame] Suggested reading",
    ]);
    expect(detail.sectionCount).toBe(4);
  });

  it("groups slides into topics proposed by the background model and links the topics", async () => {
    ctx.settings.update((s) => {
      s.models.agent = "anthropic:claude-haiku-5-5";
    });
    const prompts: string[] = [];
    const original = ctx.model;
    ctx.model = () =>
      new MockLanguageModelV4({
        doGenerate: async (options) => {
          prompts.push(JSON.stringify(options.prompt));
          const plan = {
            topics: [
              { title: "BRDF", start: 3, end: 4 },
              { title: "Implicit functions", start: 5, end: 6 },
            ],
            frame: [1, 2, 7],
          };
          return {
            content: [{ type: "text", text: `Here you go:\n${JSON.stringify(plan)}` }],
            finishReason: { unified: "stop", raw: "stop" },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 10, text: 10, reasoning: 0 },
            },
            warnings: [],
          };
        },
      });
    try {
      const detail = await deck(`moduleId=${moduleId}`);
      expect(tree(detail)).toEqual([
        "[frame] Light and materials",
        "[frame] Learning outcomes",
        "BRDF",
        "  The BRDF",
        "  Energy conservation",
        "Implicit functions",
        "  Snell's law",
        "  Total internal reflection",
        "[frame] Suggested reading",
      ]);
      expect(prompts[0]).toContain("3 Implicit functions");
      // The topic's link reaches its slides; search finds slides, not the empty topics.
      const topic = detail.sections.find((s) => s.title === "Implicit functions");
      const slide = detail.sections.find((s) => s.title === "Snell's law");
      expect(topic?.outlineNodeId).toBeTruthy();
      expect(slide?.outlineNodeId).toBe(topic?.outlineNodeId);
      const hits = await json<SearchHit[]>(await app.request(`/api/search?q=refraction`));
      expect(hits.map((h) => h.title)).toEqual(["Snell's law"]);
    } finally {
      ctx.model = original;
    }
  });
});

describe("linking by content", () => {
  /** Answers the structure prompt with one topic and the link prompt with `chapter`. */
  const model = (chapter: string | null) => () =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        const linking = JSON.stringify(options.prompt).includes("sort the sections");
        const answer = linking
          ? { links: [{ section: 1, chapter }] }
          : { topics: [{ title: "Reflexion und Brechung", start: 3, end: 6 }], frame: [1, 2, 7] };
        return {
          content: [{ type: "text", text: JSON.stringify(answer) }],
          finishReason: { unified: "stop", raw: "stop" },
          usage: {
            inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 10, text: 10, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });
  const post = (path: string, body: object = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const newModule = async (outline?: string) =>
    json<ModuleDetail>(await post("/api/modules", { name: "Computer graphics", outline }));
  const deckIn = async (id: string) => {
    const doc = await json<DocumentSummary>(await upload("deck.pdf", `moduleId=${id}`));
    await queue.idle();
    return doc.id;
  };
  const topicOf = async (id: string) => {
    const detail = await json<DocumentDetail>(await app.request(`/api/documents/${id}`));
    return { detail, topic: detail.sections.find((s) => s.title === "Reflexion und Brechung") };
  };
  let original: typeof ctx.model;
  beforeAll(() => {
    original = ctx.model;
    ctx.settings.update((s) => {
      s.models.vision = null;
      s.models.agent = "anthropic:claude-haiku-5-5";
    });
  });
  afterEach(() => {
    ctx.model = original;
  });

  it("links a topic to a chapter that shares no word with it while indexing", async () => {
    ctx.model = model("2");
    const module = await newModule("1 Color\n2 Light transport");
    const { detail, topic } = await topicOf(await deckIn(module.id));
    expect(topic?.outlineNodeId).toBe(module.outline[1]?.id);
    const slides = detail.sections.filter((s) => s.parentId === topic?.id);
    expect(slides).toHaveLength(4);
    expect(slides.every((s) => s.outlineNodeId === topic?.outlineNodeId)).toBe(true);
    expect(detail.sections.filter((s) => s.role === "frame").every((s) => !s.outlineNodeId)).toBe(true);
  });

  it("links earlier material once chapters are added, and keeps links that exist", async () => {
    ctx.model = model("1");
    const linker = new SectionLinker(ctx, 0);
    const routes = moduleRoutes(ctx, undefined, linker);
    const send = (path: string, body: object) =>
      routes.request(path, { method: "POST", body: JSON.stringify(body) });
    const module = await newModule();
    const id = await deckIn(module.id);
    expect((await topicOf(id)).topic?.outlineNodeId).toBeNull();

    const added = await json<ModuleDetail>(await send(`/${module.id}/outline`, { title: "Light transport" }));
    await vi.waitFor(async () => expect((await topicOf(id)).topic?.outlineNodeId).toBe(added.outline[0]?.id));

    ctx.model = model("2");
    await send(`/${module.id}/outline/import`, { text: "Color" });
    await linker.link(module.id);
    expect((await topicOf(id)).topic?.outlineNodeId).toBe(added.outline[0]?.id);
  });

  it("links earlier material when an outline is pasted in", async () => {
    ctx.model = model("2");
    const routes = moduleRoutes(ctx, undefined, new SectionLinker(ctx, 0));
    const module = await newModule();
    const id = await deckIn(module.id);
    const pasted = await json<ModuleDetail>(
      await routes.request(`/${module.id}/outline/import`, {
        method: "POST",
        body: JSON.stringify({ text: "1 Color\n2 Light transport" }),
      }),
    );
    await vi.waitFor(async () =>
      expect((await topicOf(id)).topic?.outlineNodeId).toBe(pasted.outline[1]?.id),
    );
  });

  it("indexes the document even when the model's links are unusable", async () => {
    const usable = model(null)();
    ctx.model = () =>
      new MockLanguageModelV4({
        doGenerate: async (options) => {
          if (JSON.stringify(options.prompt).includes("sort the sections")) throw new Error("offline");
          return usable.doGenerate(options);
        },
      });
    const module = await newModule("1 Reflexion und Brechung");
    const { detail, topic } = await topicOf(await deckIn(module.id));
    expect(detail.status).toBe("ready");
    // Titles decide instead.
    expect(topic?.outlineNodeId).toBe(module.outline[0]?.id);
  });
});

describe("upload rules", () => {
  it("rejects files that are not PDFs and unknown modules", async () => {
    const notPdf = await app.request("/api/documents?name=x.pdf", {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: "hello",
    });
    expect(notPdf.status).toBe(415);
    expect((await upload("notes.pdf", "moduleId=nope")).status).toBe(404);
  });

  it("only accepts raw PDF bodies on the upload route", async () => {
    const res = await app.request(`/api/modules`, {
      method: "POST",
      headers: { "content-type": "application/pdf" },
      body: fixture("notes.pdf"),
    });
    expect(res.status).toBe(415);
  });
});

describe("changing several documents at once", () => {
  const post = (body: object) =>
    app.request("/api/documents/bulk", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const get = async (id: string) => json<DocumentDetail>(await app.request(`/api/documents/${id}`));
  const moduleNamed = async (name: string, outline: string) =>
    json<ModuleDetail>(
      await app.request("/api/modules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, outline }),
      }),
    );
  let from: ModuleDetail;
  let doc: DocumentDetail;

  beforeAll(async () => {
    ctx.settings.update((s) => {
      s.models.vision = null;
      s.models.agent = null;
      s.models.chat = null;
    });
    from = await moduleNamed("Move from", "1 Metric spaces\n2 The gradient");
    const { id } = await json<DocumentSummary>(await upload("notes.pdf", `moduleId=${from.id}`));
    await queue.idle();
    doc = await get(id);
  });

  it("names the concepts that cite a document, and keeps the citations when it is indexed again", async () => {
    const section = doc.sections.find((s) => s.title === "2.2 The gradient");
    const concept = await ctx.db.concept.create({
      data: { name: "Gradient", shortDefinition: "", lang: "en", deviceId: ctx.deviceId },
    });
    await ctx.db.conceptContext.create({
      data: {
        conceptId: concept.id,
        moduleId: from.id,
        definitionInContext: "",
        sourceSectionIds: [section?.id ?? ""],
        deviceId: ctx.deviceId,
      },
    });
    await ctx.db.sectionMention.create({ data: { sectionId: section?.id ?? "", conceptId: concept.id } });
    expect((await get(doc.id)).citedBy).toEqual([{ id: concept.id, name: "Gradient" }]);

    expect((await post({ action: "reindex", ids: [doc.id] })).status).toBe(204);
    await queue.idle();
    const again = await get(doc.id);
    expect(again.status).toBe("ready");
    expect(again.sections.map((s) => s.id)).toEqual(doc.sections.map((s) => s.id));
    expect(again.citedBy).toEqual([{ id: concept.id, name: "Gradient" }]);
    expect(await ctx.db.sectionMention.count({ where: { sectionId: section?.id } })).toBe(1);
  });

  it("moves documents and drops the links into the old outline", async () => {
    const to = await moduleNamed("Move to", "1 Implicit functions");
    expect(doc.linkedSections).toBeGreaterThan(0);
    expect((await post({ action: "moveModule", ids: [doc.id], moduleId: "nope" })).status).toBe(404);
    expect((await post({ action: "moveModule", ids: [doc.id], moduleId: to.id })).status).toBe(204);
    expect(await get(doc.id)).toMatchObject({ moduleId: to.id, moduleName: "Move to", linkedSections: 0 });
    await new SectionLinker(ctx, 0).link(to.id);
    const linked = (await get(doc.id)).sections.filter((s) => s.outlineNodeId);
    expect(linked.map((s) => s.outlineNodeId)).toEqual([to.outline[0]?.id]);

    // Out of every module and back in: a document without a module can be moved, too.
    await post({ action: "moveModule", ids: [doc.id], moduleId: null });
    expect((await get(doc.id)).moduleId).toBeNull();
    await post({ action: "moveModule", ids: [doc.id], moduleId: from.id });
    expect((await get(doc.id)).moduleId).toBe(from.id);
  });

  it("deletes several, and refuses an empty selection", async () => {
    expect((await post({ action: "delete", ids: [] })).status).toBe(400);
    expect((await post({ action: "delete", ids: [doc.id] })).status).toBe(204);
    expect((await app.request(`/api/documents/${doc.id}`)).status).toBe(404);
    expect(await ctx.db.section.count({ where: { documentId: doc.id } })).toBe(0);
  });
});
