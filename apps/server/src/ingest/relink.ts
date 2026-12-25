/**
 * Links material that is already indexed when the outline gains chapters, so that it does not matter
 * whether the learner uploads files or adds chapters first. Only sections without a link are
 * touched: links that exist stay as they are.
 */
import type { AiContext } from "../ai/run.ts";
import { linkByContent } from "./content-link.ts";
import { moduleOutline } from "./outline.ts";

/** Chapters are often typed in one after another; linking waits until the learner pauses. */
const QUIET_MS = 10_000;

export class SectionLinker {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private running: Promise<void> = Promise.resolve();

  constructor(
    private readonly ctx: AiContext,
    private readonly quietMs = QUIET_MS,
  ) {}

  /** Links the module's unlinked sections in the background once the outline has been quiet for a while. */
  schedule(moduleId: string) {
    clearTimeout(this.timers.get(moduleId));
    const timer = setTimeout(() => {
      this.timers.delete(moduleId);
      // One run at a time, so two never pay for the same sections.
      this.running = this.running
        .then(() => this.link(moduleId))
        // The sections stay unlinked and are tried again with the next chapter or indexing.
        .catch((error) => console.warn(`[link] module ${moduleId}: ${String(error).slice(0, 300)}`));
    }, this.quietMs);
    timer.unref();
    this.timers.set(moduleId, timer);
  }

  /** Links every unlinked content section of the module's indexed documents. */
  async link(moduleId: string) {
    const { db } = this.ctx;
    const outline = await moduleOutline(this.ctx, moduleId);
    if (outline.length === 0) return;
    // A link to a deleted chapter counts as none.
    const unlinked = { OR: [{ outlineNodeId: null }, { outlineNode: { deletedAt: { not: null } } }] };
    const documents = await db.document.findMany({
      where: {
        moduleId,
        deletedAt: null,
        status: "ready",
        sections: { some: { parentId: null, role: "content", ...unlinked } },
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, title: true },
    });
    for (const document of documents) {
      const sections = await db.section.findMany({
        where: { documentId: document.id, parentId: null, role: "content", ...unlinked },
        orderBy: { position: "asc" },
        include: { children: { orderBy: { position: "asc" }, select: { title: true, text: true } } },
      });
      const links = await linkByContent(
        this.ctx,
        document.title,
        sections.map((s) => ({
          title: s.title,
          text: s.text || s.children.map((c) => c.text).join("\n"),
          slides: s.children.map((c) => c.title),
        })),
        outline,
      );
      for (const [i, section] of sections.entries()) {
        const outlineNodeId = links[i];
        if (!outlineNodeId) continue;
        // Checked again on write: the learner may have linked it or marked it as frame meanwhile.
        const { count } = await db.section.updateMany({
          where: { id: section.id, role: "content", ...unlinked },
          data: { outlineNodeId },
        });
        if (count === 0) continue;
        // A topic passes its link on to its slides.
        await db.section.updateMany({ where: { parentId: section.id }, data: { outlineNodeId } });
      }
    }
  }
}
