/**
 * Links material that is already indexed to the module outline, e.g. when the outline came after the
 * upload. Only sections without a link are touched, so links the learner set stay as they are.
 */
import type { SectionLinkStatus } from "@sokra/shared";
import type { AiContext } from "../ai/run.ts";
import { linkByContent } from "./content-link.ts";
import { moduleOutline } from "./outline.ts";

const IDLE: SectionLinkStatus = {
  state: "idle",
  documentsDone: 0,
  documentsTotal: 0,
  linked: 0,
  error: null,
};

export class SectionLinker {
  private readonly status = new Map<string, SectionLinkStatus>();

  constructor(private readonly ctx: AiContext) {}

  get(moduleId: string): SectionLinkStatus {
    return this.status.get(moduleId) ?? IDLE;
  }

  /** Starts linking in the background. Returns false if it already runs for this module. */
  start(moduleId: string): boolean {
    if (this.get(moduleId).state === "running") return false;
    const status: SectionLinkStatus = { ...IDLE, state: "running" };
    this.status.set(moduleId, status);
    this.run(moduleId, status).then(
      () => {
        status.state = "done";
      },
      (error) => {
        status.state = "failed";
        status.error = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      },
    );
    return true;
  }

  private async run(moduleId: string, status: SectionLinkStatus) {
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
    status.documentsTotal = documents.length;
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
        status.linked++;
      }
      status.documentsDone++;
    }
  }
}
