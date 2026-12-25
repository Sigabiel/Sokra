import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AiContext } from "../ai/run.ts";
import { generateFor } from "../ai/run.ts";
import { agentLanguage } from "../settings/store.ts";
import { indexWebDocument } from "../web/save.ts";
import { pageImagePath, readBlob } from "./blobs.ts";
import { linkWhileIndexing } from "./content-link.ts";
import type { OutlineEntry } from "./link.ts";
import { moduleOutline } from "./outline.ts";
import { bookmarks, openPdf, pageText, renderPage } from "./pdf.ts";
import { dropFromIndex, indexSections } from "./search.ts";
import { SectionIds } from "./section-ids.ts";
import { applyPlan, type BuiltSection, buildSections, markFrame } from "./sections.ts";
import {
  heuristicPlan,
  parseJsonObject,
  type SlideInfo,
  type StructurePlan,
  structurePrompt,
  validatePlan,
} from "./structure.ts";

/** Pages with less text than this are read by the vision model in scripts (scans, figures, formulas as images). */
const MIN_TEXT = 80;
/** Average characters per page below which a document counts as slides. */
const SLIDES_MAX_AVG_TEXT = 500;

const VISION_PROMPT = `Transcribe this page of study material.
- Keep the original language and wording.
- Write formulas as LaTeX ($…$ inline, $$…$$ for display).
- Describe each figure or diagram in one or two sentences in square brackets: what it shows and its message.
- Output only the transcription, no preamble.`;

/**
 * Indexes documents one at a time in the background: page text and images, slides and image-only
 * pages through the vision model, sections linked to the module outline, full-text index.
 * Survives restarts: documents left in "processing" are queued again on start.
 */
export class IngestQueue {
  private running: Promise<void> | null = null;

  constructor(private readonly ctx: AiContext) {}

  async resume() {
    await this.ctx.db.document.updateMany({ where: { status: "processing" }, data: { status: "queued" } });
    this.kick();
  }

  /** Starts working through the queue unless it already runs. */
  kick() {
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Resolves once the queue is empty (tests). */
  idle() {
    return this.running ?? Promise.resolve();
  }

  private async drain() {
    for (;;) {
      const next = await this.ctx.db.document.findFirst({
        where: { status: "queued", deletedAt: null },
        orderBy: { createdAt: "asc" },
      });
      if (!next) return;
      try {
        await this.index(next.id);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await this.ctx.db.document.update({
          where: { id: next.id },
          data: { status: "failed", error: message.slice(0, 500) },
        });
      }
    }
  }

  private visionAvailable() {
    return this.ctx.settings.get().models.vision !== null;
  }

  private async index(documentId: string) {
    const { db, dataDir } = this.ctx;
    const doc = await db.document.findUniqueOrThrow({ where: { id: documentId } });
    const ids = await SectionIds.of(db, documentId);
    if (doc.kind === "web") {
      await this.clearDerived(documentId);
      await indexWebDocument(this.ctx, documentId, "content", ids);
      return;
    }
    await db.document.update({
      where: { id: documentId },
      data: { status: "processing", progress: 0, error: null },
    });
    await this.clearDerived(documentId);

    const pdf = await openPdf(readBlob(dataDir, doc.blobHash));
    try {
      await db.document.update({ where: { id: documentId }, data: { pageCount: pdf.numPages } });

      // First pass: text layer and size of every page, to decide how to read the document.
      const pages: { page: number; text: string; width: number; height: number }[] = [];
      for (let n = 1; n <= pdf.numPages; n++) {
        const page = await pdf.getPage(n);
        const { width, height } = page.getViewport({ scale: 1 });
        pages.push({ page: n, text: await pageText(page), width, height });
        page.cleanup();
      }
      const avg = pages.reduce((sum, p) => sum + p.text.length, 0) / Math.max(1, pages.length);
      const landscape = pages.filter((p) => p.width > p.height).length > pages.length / 2;
      const kind = landscape || avg < SLIDES_MAX_AVG_TEXT ? "slides" : "script";
      await db.document.update({ where: { id: documentId }, data: { kind } });

      // Second pass: page images, and the vision model where text alone is not enough.
      const vision = this.visionAvailable();
      for (const p of pages) {
        if ((await db.document.findUnique({ where: { id: documentId } }))?.deletedAt) return;
        const page = await pdf.getPage(p.page);
        const png = await renderPage(page);
        page.cleanup();
        const file = pageImagePath(dataDir, documentId, p.page);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, png);

        let text = p.text;
        let method: "text" | "vision" = "text";
        if (vision && (kind === "slides" || p.text.length < MIN_TEXT)) {
          const result = await generateFor(this.ctx, "vision", "ingestion", {
            maxOutputTokens: 4000,
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: VISION_PROMPT },
                  ...(p.text ? [{ type: "text" as const, text: `Text layer of the page:\n${p.text}` }] : []),
                  { type: "file", data: new Uint8Array(png), mediaType: "image/png" },
                ],
              },
            ],
          });
          text = result.text.trim() || p.text;
          method = "vision";
        }
        p.text = text;
        await db.documentPage.create({
          data: { documentId, page: p.page, text, method, width: p.width, height: p.height },
        });
        await db.document.update({ where: { id: documentId }, data: { progress: p.page } });
      }

      // Sections, linked to the module's outline, and the search index.
      const marks = await bookmarks(pdf);
      // The learner may have moved it to another module while the pages were read.
      const { moduleId } = await db.document.findUniqueOrThrow({ where: { id: documentId } });
      const outline = moduleId ? await moduleOutline(this.ctx, moduleId) : [];
      let built = buildSections(pages, { bookmarks: marks, kind, title: doc.title });
      if (kind === "slides" && marks.length === 0) {
        const slides = built.map((s) => ({ page: s.pageStart, title: s.title, text: s.text }));
        built = applyPlan(built, await this.slidePlan(slides, outline));
      } else {
        built = markFrame(built);
      }

      const links = await this.links(doc.title, built, outline);
      const created: { id: string; title: string; text: string }[] = [];
      let position = 0;
      const save = async (s: BuiltSection, parentId: string | null, link: string | null) => {
        const frame = s.role === "frame";
        const title = s.title.slice(0, 300);
        const row = await db.section.create({
          data: {
            ...ids.take(title, s.pageStart, parentId !== null),
            documentId,
            parentId,
            position: ++position,
            role: frame ? "frame" : "content",
            title,
            text: s.text,
            pageStart: s.pageStart,
            pageEnd: s.pageEnd,
            outlineNodeId: frame ? null : link,
          },
        });
        // Topics hold no text of their own; their slides are what search finds.
        if (s.text) created.push(row);
        for (const child of s.children ?? []) await save(child, row.id, frame ? null : link);
      };
      for (const [i, s] of built.entries()) await save(s, null, links[i] ?? null);
      await indexSections(db, documentId, created);
      // Moved while the sections were being linked: those links lead into the old module.
      const now = await db.document.findUniqueOrThrow({ where: { id: documentId } });
      if (now.moduleId !== moduleId)
        await db.section.updateMany({ where: { documentId }, data: { outlineNodeId: null } });
      await db.document.update({ where: { id: documentId }, data: { status: "ready" } });
      this.ctx.semantic?.schedule();
    } finally {
      await pdf.cleanup();
      await pdf.loadingTask.destroy();
    }
  }

  /**
   * Topics and frame slides of a slide deck: from the background model (or the chat model) when one
   * is chosen, logged as ingestion; otherwise, or when its answer is unusable, from the heuristic.
   */
  private async slidePlan(slides: SlideInfo[], outline: OutlineEntry[]): Promise<StructurePlan> {
    const { models } = this.ctx.settings.get();
    const purpose = models.agent ? "agent" : models.chat ? "chat" : null;
    if (!purpose || slides.length < 4) return heuristicPlan(slides);
    try {
      const result = await generateFor(this.ctx, purpose, "ingestion", {
        maxOutputTokens: 4000,
        prompt: structurePrompt(
          slides,
          outline.map((o) => `${o.number} ${o.title}`),
          agentLanguage(this.ctx.settings.get()),
        ),
      });
      return validatePlan(parseJsonObject(result.text), slides) ?? heuristicPlan(slides);
    } catch {
      return heuristicPlan(slides);
    }
  }

  /** Outline node per top-level section, by content. Frame sections are never linked and not sent. */
  private async links(title: string, built: BuiltSection[], outline: OutlineEntry[]) {
    const content = built.filter((s) => s.role !== "frame");
    const links = await linkWhileIndexing(
      this.ctx,
      title,
      content.map((s) => ({
        title: s.title,
        text: s.text || (s.children ?? []).map((c) => c.text).join("\n"),
        slides: (s.children ?? []).map((c) => c.title),
      })),
      outline,
    );
    const byContent = new Map(content.map((s, i) => [s, links[i] ?? null]));
    return built.map((s) => byContent.get(s) ?? null);
  }

  /** Removes sections, pages, page images and search entries of a document (all derived). */
  async clearDerived(documentId: string) {
    const { db, dataDir } = this.ctx;
    await dropFromIndex(db, documentId);
    await db.sectionMention.deleteMany({ where: { section: { documentId } } });
    await db.section.deleteMany({ where: { documentId } });
    await db.documentPage.deleteMany({ where: { documentId } });
    rmSync(join(dataDir, "pages", documentId), { recursive: true, force: true });
  }
}
