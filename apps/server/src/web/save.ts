import type { AiContext } from "../ai/run.ts";
import { readBlob, writeBlob } from "../ingest/blobs.ts";
import { linkWhileIndexing } from "../ingest/content-link.ts";
import { linkSections } from "../ingest/link.ts";
import { moduleOutline } from "../ingest/outline.ts";
import { indexSections } from "../ingest/search.ts";
import type { SectionIds } from "../ingest/section-ids.ts";
import { WebError } from "./ollama.ts";
import { type ReadPage, readPage } from "./reader.ts";
import { splitMarkdown } from "./split.ts";
import { judgeSource, siteOf } from "./trust.ts";

const LIVE = { deletedAt: null } as const;

/** Address without the fragment and trailing slash, so the same page is not saved twice. */
export function normalUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.href.replace(/\/$/, "");
  } catch {
    return url;
  }
}

/**
 * Saves a web page as material of a module: its readable text as a Markdown blob (the copy the
 * sources were checked against, since pages change), split into parts at its headings. Each part
 * is one "page" and one section, linked to the module outline and indexed for search, right away. The
 * same address in the same module is saved once.
 */
export async function saveWebPage(
  ctx: AiContext,
  /**
   * `page`: already read (research), so it is not fetched twice. `links`: how its parts find their
   * chapter; research links its sources itself, so it needs no model call per page.
   */
  input: { moduleId: string; url: string; page?: ReadPage; links?: "content" | "title" },
  resolve?: Parameters<typeof readPage>[2],
) {
  const { db, deviceId } = ctx;
  const web = ctx.settings.get().web;
  if (judgeSource(input.url, web) === "blocked")
    throw new WebError("blocked", "This site is blocked in Settings");
  const existing = await db.document.findFirst({
    where: { moduleId: input.moduleId, url: normalUrl(input.url), ...LIVE },
  });
  if (existing) return { document: existing, created: false };

  const page = input.page ?? (await readPage(ctx, input.url, resolve));
  const url = normalUrl(page.url);
  const trust = judgeSource(url, web);
  if (trust === "blocked") throw new WebError("blocked", "This site is blocked in Settings");
  const again = await db.document.findFirst({ where: { moduleId: input.moduleId, url, ...LIVE } });
  if (again) return { document: again, created: false };

  const hash = await storeCopy(ctx, page.markdown);
  const document = await db.document.create({
    data: {
      moduleId: input.moduleId,
      title: page.title,
      blobHash: hash,
      kind: "web",
      status: "processing",
      url,
      site: siteOf(url),
      fetchedAt: new Date(),
      trust,
      lang: null,
      deviceId,
    },
  });
  await indexWebDocument(ctx, document.id, input.links);
  return { document: await db.document.findUniqueOrThrow({ where: { id: document.id } }), created: true };
}

/** Loads a saved page again from its address and puts the new text in place of the old copy. */
export async function refetchWebPage(ctx: AiContext, documentId: string) {
  const { db, deviceId } = ctx;
  const { url } = await db.document.findUniqueOrThrow({ where: { id: documentId } });
  if (!url) return;
  if (judgeSource(url, ctx.settings.get().web) === "blocked")
    throw new WebError("blocked", "This site is blocked in Settings");
  const page = await readPage(ctx, url);
  const hash = await storeCopy(ctx, page.markdown);
  await db.document.update({
    where: { id: documentId },
    data: { blobHash: hash, fetchedAt: new Date(), status: "queued", progress: 0, error: null, deviceId },
  });
}

/** Stores a page's Markdown as a blob and returns its hash. */
async function storeCopy({ db, dataDir }: AiContext, markdown: string): Promise<string> {
  const bytes = new TextEncoder().encode(markdown);
  const hash = writeBlob(dataDir, bytes);
  await db.blob.upsert({
    where: { hash },
    update: {},
    create: { hash, size: bytes.length, mimeType: "text/markdown" },
  });
  return hash;
}

/** Builds pages, sections and the search entries of a saved web page from its stored copy. */
export async function indexWebDocument(
  ctx: AiContext,
  documentId: string,
  linkBy: "content" | "title" = "content",
  /** IDs of the sections it had before, when it is indexed again. */
  ids?: SectionIds,
) {
  const { db, dataDir } = ctx;
  const doc = await db.document.findUniqueOrThrow({ where: { id: documentId } });
  const markdown = new TextDecoder().decode(readBlob(dataDir, doc.blobHash));
  const parts = splitMarkdown(markdown, doc.title);
  const outline = doc.moduleId ? await moduleOutline(ctx, doc.moduleId) : [];
  const links =
    linkBy === "content"
      ? await linkWhileIndexing(
          ctx,
          doc.title,
          parts.map((p) => ({ title: p.title, text: p.text, slides: [] })),
          outline,
        )
      : linkSections(
          parts.map((p) => p.title),
          outline,
        );
  const created: { id: string; title: string; text: string }[] = [];
  for (const [i, part] of parts.entries()) {
    const page = i + 1;
    await db.documentPage.create({
      data: { documentId, page, text: part.text, method: "text", width: 0, height: 0 },
    });
    const title = part.title.slice(0, 300);
    const row = await db.section.create({
      data: {
        ...ids?.take(title, page),
        documentId,
        position: page,
        role: "content",
        title,
        text: part.text,
        pageStart: page,
        pageEnd: page,
        outlineNodeId: links[i] ?? null,
      },
    });
    created.push(row);
  }
  await indexSections(db, documentId, created);
  await db.document.update({
    where: { id: documentId },
    data: { status: "ready", pageCount: parts.length, progress: parts.length, error: null },
  });
  ctx.semantic?.schedule();
}

/** The section of a saved page that says most about a concept, to cite it. */
export async function bestSection(
  ctx: AiContext,
  documentId: string,
  names: string[],
): Promise<string | null> {
  const sections = await ctx.db.section.findMany({
    where: { documentId },
    orderBy: { position: "asc" },
    select: { id: true, title: true, text: true },
  });
  const needles = names.map((n) => n.toLowerCase()).filter((n) => n.length > 1);
  let best: { id: string; score: number } | null = null;
  for (const s of sections) {
    const title = s.title.toLowerCase();
    const text = s.text.toLowerCase();
    const score = needles.reduce(
      (sum, n) => sum + (title.includes(n) ? 10 : 0) + Math.min(10, text.split(n).length - 1),
      0,
    );
    if (!best || score > best.score) best = { id: s.id, score };
  }
  return best?.id ?? null;
}
