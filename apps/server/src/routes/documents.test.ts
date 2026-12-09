import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DocumentDetail, DocumentSummary, ModuleDetail, SearchHit } from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";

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
