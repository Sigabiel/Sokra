import { existsSync, readFileSync } from "node:fs";
import type {
  ApiError,
  DocumentDetail,
  DocumentSummary,
  PageHighlight,
  SearchHit,
  SectionDto,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { blobPath, pageImagePath, writeBlob } from "../ingest/blobs.ts";
import { highlightOnPage } from "../ingest/highlight.ts";
import type { IngestQueue } from "../ingest/queue.ts";
import { hybridSearch } from "../semantic/hybrid.ts";

const MAX_UPLOAD = 300 * 1024 * 1024;
const LIVE = { deletedAt: null } as const;

const include = {
  module: { select: { name: true } },
  pages: { select: { method: true } },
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

type Row = {
  id: string;
  title: string;
  moduleId: string | null;
  pageCount: number | null;
  kind: "script" | "slides" | null;
  status: "queued" | "processing" | "ready" | "failed";
  progress: number;
  error: string | null;
  createdAt: Date;
  module: { name: string } | null;
  pages: { method: "text" | "vision" }[];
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

function summary(d: Row): DocumentSummary {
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
    visionPages: d.pages.filter((p) => p.method === "vision").length,
    // Top-level content sections: topics and slides or chapters outside a topic.
    sectionCount: d.sections.filter((s) => !s.parentId && s.role === "content").length,
    linkedSections: d.sections.filter((s) => !s.parentId && s.role === "content" && s.outlineNodeId).length,
    createdAt: d.createdAt.toISOString(),
  };
}

function detail(d: Row): DocumentDetail {
  return {
    ...summary(d),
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

export function documentRoutes(ctx: AiContext, queue: IngestQueue) {
  const { db, deviceId, dataDir } = ctx;
  const find = (id: string) => db.document.findFirst({ where: { id, ...LIVE }, include });

  return new Hono()
    .get("/", async (c) => {
      const moduleId = c.req.query("moduleId");
      const docs = await db.document.findMany({
        where: { ...LIVE, ...(moduleId ? { moduleId } : {}) },
        include,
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
    .get("/:id", async (c) => {
      const doc = await find(c.req.param("id"));
      return doc ? c.json<DocumentDetail>(detail(doc)) : notFound(c);
    })
    .get("/:id/file", async (c) => {
      const doc = await find(c.req.param("id"));
      if (!doc) return notFound(c);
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
      if (!quote.trim()) return c.json<PageHighlight>({ rects: [] });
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
      return updated ? c.json<DocumentDetail>(detail(updated)) : notFound(c);
    })
    .delete("/:id", async (c) => {
      const doc = await find(c.req.param("id"));
      if (!doc) return notFound(c);
      await db.document.update({ where: { id: doc.id }, data: { deletedAt: new Date(), deviceId } });
      await queue.clearDerived(doc.id);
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
      include: { document: { select: { title: true, moduleId: true } } },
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
      });
    }
    return c.json<SearchHit[]>(hits.slice(0, 30));
  });
}
