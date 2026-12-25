import { existsSync, readFileSync } from "node:fs";
import type {
  ApiError,
  DocumentDetail,
  DocumentSummary,
  PageHighlight,
  SearchHit,
  SectionDto,
  WebPageText,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { stringList } from "../concepts/store.ts";
import { blobPath, pageImagePath, writeBlob } from "../ingest/blobs.ts";
import { highlightOnPage } from "../ingest/highlight.ts";
import type { IngestQueue } from "../ingest/queue.ts";
import { SectionLinker } from "../ingest/relink.ts";
import { hybridSearch } from "../semantic/hybrid.ts";
import { WebError } from "../web/ollama.ts";
import { refetchWebPage, saveWebPage } from "../web/save.ts";

const MAX_UPLOAD = 300 * 1024 * 1024;
const LIVE = { deletedAt: null } as const;

const summaryInclude = {
  module: { select: { name: true } },
  pages: { where: { method: "vision" as const }, select: { page: true } },
  sections: {
    where: { parentId: null, role: "content" as const },
    select: { parentId: true, role: true, outlineNodeId: true },
  },
};

const include = {
  ...summaryInclude,
  sections: {
    select: {
      id: true,
      parentId: true,
      role: true,
      title: true,
      pageStart: true,
      pageEnd: true,
      outlineNodeId: true,
      text: true,
    },
    orderBy: { position: "asc" as const },
  },
};

type SummaryRow = {
  id: string;
  title: string;
  moduleId: string | null;
  pageCount: number | null;
  kind: "script" | "slides" | "web" | null;
  url: string | null;
  site: string | null;
  trust: "primary" | "reference" | "unrated" | null;
  fetchedAt: Date | null;
  status: "queued" | "processing" | "ready" | "failed";
  progress: number;
  error: string | null;
  createdAt: Date;
  module: { name: string } | null;
  pages: { page: number }[];
  sections: { parentId: string | null; role: "content" | "frame"; outlineNodeId: string | null }[];
};

type Row = Omit<SummaryRow, "sections"> & {
  sections: {
    id: string;
    parentId: string | null;
    role: "content" | "frame";
    title: string;
    pageStart: number;
    pageEnd: number;
    outlineNodeId: string | null;
    text: string;
  }[];
};

function summary(d: SummaryRow): DocumentSummary {
  return {
    id: d.id,
    title: d.title,
    moduleId: d.moduleId,
    moduleName: d.module?.name ?? null,
    pageCount: d.pageCount,
    kind: d.kind,
    status: d.status,
    progress: d.progress,
    error: d.error,
    visionPages: d.pages.length,
    // Top-level content sections: topics and slides or chapters outside a topic.
    sectionCount: d.sections.filter((s) => !s.parentId && s.role === "content").length,
    linkedSections: d.sections.filter((s) => !s.parentId && s.role === "content" && s.outlineNodeId).length,
    createdAt: d.createdAt.toISOString(),
    url: d.url,
    site: d.site,
    trust: d.trust,
    fetchedAt: d.fetchedAt?.toISOString() ?? null,
  };
}

function detail(d: Row, citedBy: DocumentDetail["citedBy"]): DocumentDetail {
  return {
    ...summary(d),
    citedBy,
    sections: d.sections.map(
      (s): SectionDto => ({
        id: s.id,
        parentId: s.parentId,
        role: s.role,
        title: s.title,
        pageStart: s.pageStart,
        pageEnd: s.pageEnd,
        outlineNodeId: s.outlineNodeId,
        preview: s.text.replace(/\s+/g, " ").slice(0, 160),
      }),
    ),
  };
}

/** "Analysis_II-Skript.pdf" → "Analysis II-Skript" */
const titleFromName = (name: string) =>
  name
    .replace(/\.pdf$/i, "")
    .replace(/[_]+/g, " ")
    .trim()
    .slice(0, 200) || "Untitled";

const notFound = (c: Context, what = "document_not_found") => c.json<ApiError>({ error: what }, 404);

const WEB_STATUS = {
  not_allowed: 400,
  no_search: 400,
  blocked: 403,
  not_readable: 422,
  fetch_failed: 502,
} as const;

/** A web page that could not be saved, with the reason the web app explains. */
export function webFailure(c: Context, error: unknown) {
  if (error instanceof WebError) return c.json<ApiError>({ error: error.code }, WEB_STATUS[error.code]);
  throw error;
}

const webInput = z.object({ url: z.string().trim().min(4).max(2000), moduleId: z.string() });

const ids = z.array(z.string()).min(1).max(5000);
const bulkInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("moveModule"), ids, moduleId: z.string().nullable() }),
  z.object({ action: z.literal("reindex"), ids }),
  z.object({ action: z.literal("delete"), ids }),
]);

export function documentRoutes(ctx: AiContext, queue: IngestQueue, linker = new SectionLinker(ctx)) {
  const { db, deviceId, dataDir } = ctx;
  const find = (id: string) => db.document.findFirst({ where: { id, ...LIVE }, include });

  /** Concepts with a context that was taken from one of the document's sections. */
  async function citedBy(doc: Row): Promise<DocumentDetail["citedBy"]> {
    const own = new Set(doc.sections.map((s) => s.id));
    if (own.size === 0) return [];
    const contexts = await db.conceptContext.findMany({
      where: { ...LIVE, concept: { ...LIVE, mergedIntoId: null } },
      select: { sourceSectionIds: true, concept: { select: { id: true, name: true } } },
    });
    const concepts = new Map(
      contexts
        .filter((c) => stringList(c.sourceSectionIds).some((id) => own.has(id)))
        .map((c) => [c.concept.id, c.concept]),
    );
    return [...concepts.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async function remove(docIds: string[]) {
    await db.document.updateMany({
      where: { id: { in: docIds }, ...LIVE },
      data: { deletedAt: new Date(), deviceId },
    });
    for (const id of docIds) await queue.clearDerived(id);
  }

  return new Hono()
    .get("/", async (c) => {
      const moduleId = c.req.query("moduleId");
      const docs = await db.document.findMany({
        where: { ...LIVE, ...(moduleId ? { moduleId } : {}) },
        include: summaryInclude,
        orderBy: { createdAt: "desc" },
      });
      return c.json<DocumentSummary[]>(docs.map(summary));
    })
    .post("/", async (c) => {
      const moduleId = c.req.query("moduleId") || null;
      if (moduleId && !(await db.module.findFirst({ where: { id: moduleId, ...LIVE } }))) {
        return notFound(c, "module_not_found");
      }
      const length = Number(c.req.header("content-length") ?? 0);
      if (length > MAX_UPLOAD) return c.json<ApiError>({ error: "too_large" }, 413);
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > MAX_UPLOAD) return c.json<ApiError>({ error: "too_large" }, 413);
      if (new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
        return c.json<ApiError>({ error: "not_a_pdf" }, 415);
      }
      const hash = writeBlob(dataDir, bytes);
      await db.blob.upsert({
        where: { hash },
        update: {},
        create: { hash, size: bytes.length, mimeType: "application/pdf" },
      });
      // The same file in the same module is not indexed twice.
      const existing = await db.document.findFirst({ where: { blobHash: hash, moduleId, ...LIVE }, include });
      if (existing) return c.json<DocumentSummary>(summary(existing), 200);

      const created = await db.document.create({
        data: { title: titleFromName(c.req.query("name") ?? ""), moduleId, blobHash: hash, deviceId },
        include,
      });
      void queue.kick();
      return c.json<DocumentSummary>(summary(created), 201);
    })
    .post("/web", async (c) => {
      const body = webInput.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json<ApiError>({ error: "invalid_request" }, 400);
      if (!(await db.module.findFirst({ where: { id: body.data.moduleId, ...LIVE } })))
        return notFound(c, "module_not_found");
      try {
        const { document, created } = await saveWebPage(ctx, body.data);
        const row = await find(document.id);
        return row ? c.json<DocumentSummary>(summary(row), created ? 201 : 200) : notFound(c);
      } catch (error) {
        return webFailure(c, error);
      }
    })
    .post("/bulk", async (c) => {
      const parsed = bulkInput.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json<ApiError>({ error: "invalid_request" }, 400);
      const body = parsed.data;
      if (body.action === "delete") {
        const live = await db.document.findMany({
          where: { id: { in: body.ids }, ...LIVE },
          select: { id: true },
        });
        await remove(live.map((d) => d.id));
      } else if (body.action === "reindex") {
        await db.document.updateMany({
          // What is being read right now, or waits already, does not start over.
          where: { id: { in: body.ids }, status: { in: ["ready", "failed"] }, ...LIVE },
          data: { status: "queued", progress: 0, error: null },
        });
        void queue.kick();
      } else {
        const { moduleId } = body;
        if (moduleId && !(await db.module.findFirst({ where: { id: moduleId, ...LIVE } })))
          return notFound(c, "module_not_found");
        const chosen = await db.document.findMany({
          where: { id: { in: body.ids }, ...LIVE },
          select: { id: true, moduleId: true },
        });
        // Not as a condition in the query: SQL's "not equal" leaves out documents without a module.
        const moving = chosen.filter((d) => d.moduleId !== moduleId);
        const where = { in: moving.map((d) => d.id) };
        await db.$transaction([
          db.document.updateMany({ where: { id: where }, data: { moduleId, deviceId } }),
          // The links lead into the old module's outline; the linker finds the chapters of the new one.
          db.section.updateMany({ where: { documentId: where }, data: { outlineNodeId: null } }),
        ]);
        if (moduleId && moving.length > 0) linker.schedule(moduleId);
      }
      return c.body(null, 204);
    })
    .get("/:id", async (c) => {
      const doc = await find(c.req.param("id"));
      return doc ? c.json<DocumentDetail>(detail(doc, await citedBy(doc))) : notFound(c);
    })
    .get("/:id/text/:page", async (c) => {
      const page = Number(c.req.param("page"));
      const doc = await find(c.req.param("id"));
      if (doc?.kind !== "web" || !doc.url || !Number.isInteger(page)) return notFound(c);
      const part = await db.documentPage.findUnique({
        where: { documentId_page: { documentId: doc.id, page } },
      });
      const section = await db.section.findFirst({ where: { documentId: doc.id, pageStart: page } });
      if (!part) return notFound(c, "page_not_found");
      return c.json<WebPageText>({
        documentId: doc.id,
        page,
        pageCount: doc.pageCount ?? 1,
        title: section?.title ?? doc.title,
        text: part.text,
        url: doc.url,
        site: doc.site ?? "",
        fetchedAt: (doc.fetchedAt ?? doc.createdAt).toISOString(),
      });
    })
    .get("/:id/file", async (c) => {
      const doc = await find(c.req.param("id"));
      if (!doc) return notFound(c);
      if (doc.kind === "web") {
        const row = await db.document.findUniqueOrThrow({ where: { id: doc.id } });
        return c.body(readFileSync(blobPath(dataDir, row.blobHash)), 200, {
          "content-type": "text/markdown; charset=utf-8",
          "content-disposition": `inline; filename="${encodeURIComponent(doc.title)}.md"`,
        });
      }
      return c.body(
        readFileSync(
          blobPath(dataDir, (await db.document.findUniqueOrThrow({ where: { id: doc.id } })).blobHash),
        ),
        200,
        {
          "content-type": "application/pdf",
          "content-disposition": `inline; filename="${encodeURIComponent(doc.title)}.pdf"`,
        },
      );
    })
    .get("/:id/pages/:page", async (c) => {
      const page = Number(c.req.param("page"));
      const doc = await find(c.req.param("id"));
      if (!doc || !Number.isInteger(page)) return notFound(c);
      const file = pageImagePath(dataDir, doc.id, page);
      if (!existsSync(file)) return notFound(c, "page_not_found");
      return c.body(readFileSync(file), 200, {
        "content-type": "image/png",
        "cache-control": "max-age=3600",
      });
    })
    .get("/:id/pages/:page/highlight", async (c) => {
      const page = Number(c.req.param("page"));
      const quote = (c.req.query("q") ?? "").slice(0, 600);
      const doc = await find(c.req.param("id"));
      if (!doc || !Number.isInteger(page)) return notFound(c);
      if (!quote.trim() || doc.kind === "web") return c.json<PageHighlight>({ rects: [] });
      return c.json<PageHighlight>(await highlightOnPage(dataDir, doc.blobHash, page, quote));
    })
    .post("/:id/reindex", async (c) => {
      const doc = await find(c.req.param("id"));
      if (!doc) return notFound(c);
      await db.document.update({
        where: { id: doc.id },
        data: { status: "queued", progress: 0, error: null },
      });
      void queue.kick();
      const updated = await find(doc.id);
      return updated ? c.json<DocumentDetail>(detail(updated, await citedBy(updated))) : notFound(c);
    })
    .post("/:id/refetch", async (c) => {
      const doc = await find(c.req.param("id"));
      if (doc?.kind !== "web") return notFound(c);
      try {
        await refetchWebPage(ctx, doc.id);
      } catch (error) {
        return webFailure(c, error);
      }
      void queue.kick();
      return c.body(null, 204);
    })
    .delete("/:id", async (c) => {
      const doc = await find(c.req.param("id"));
      if (!doc) return notFound(c);
      await remove([doc.id]);
      return c.body(null, 204);
    });
}

const sectionUpdate = z
  .object({ outlineNodeId: z.string().nullable().optional(), role: z.enum(["content", "frame"]).optional() })
  .refine((b) => b.outlineNodeId !== undefined || b.role !== undefined);

export function sectionRoutes({ db }: AiContext) {
  return new Hono().patch("/:id", async (c) => {
    try {
      const body = sectionUpdate.parse(await c.req.json());
      const section = await db.section.findUnique({
        where: { id: c.req.param("id") },
        include: { document: true },
      });
      if (!section || section.document.deletedAt) return notFound(c, "section_not_found");
      if (body.outlineNodeId && section.role === "frame" && body.role !== "content")
        return c.json<ApiError>({ error: "frame_section" }, 400);
      if (body.outlineNodeId) {
        const node = await db.moduleOutlineNode.findFirst({ where: { id: body.outlineNodeId, ...LIVE } });
        if (!node || node.moduleId !== section.document.moduleId)
          return notFound(c, "outline_node_not_found");
      }
      // A topic passes its link and role on to its slides; frame sections are never linked.
      const data = {
        ...(body.role !== undefined && { role: body.role }),
        ...(body.outlineNodeId !== undefined && { outlineNodeId: body.outlineNodeId }),
        ...(body.role === "frame" && { outlineNodeId: null }),
      };
      await db.section.updateMany({
        where: { OR: [{ id: section.id }, { parentId: section.id }] },
        data,
      });
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
      throw error;
    }
  });
}

export function searchRoutes(ctx: AiContext) {
  const { db } = ctx;
  return new Hono().get("/", async (c) => {
    const q = (c.req.query("q") ?? "").slice(0, 200);
    const moduleId = c.req.query("moduleId");
    const rows = await hybridSearch(ctx, ctx.semantic, q, { moduleId, limit: 60 });
    if (rows.length === 0) return c.json<SearchHit[]>([]);
    const sections = await db.section.findMany({
      where: { id: { in: rows.map((r) => r.sectionId) }, document: LIVE },
      include: { document: { select: { title: true, moduleId: true, url: true } } },
    });
    const byId = new Map(sections.map((s) => [s.id, s]));
    const hits: SearchHit[] = [];
    for (const row of rows) {
      const s = byId.get(row.sectionId);
      if (!s || (moduleId && s.document.moduleId !== moduleId)) continue;
      hits.push({
        sectionId: s.id,
        documentId: s.documentId,
        documentTitle: s.document.title,
        moduleId: s.document.moduleId,
        title: s.title,
        pageStart: s.pageStart,
        pageEnd: s.pageEnd,
        snippet: row.snippet,
        documentUrl: s.document.url,
      });
    }
    return c.json<SearchHit[]>(hits.slice(0, 30));
  });
}
