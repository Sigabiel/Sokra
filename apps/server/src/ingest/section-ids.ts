import type { DataContext } from "../db.ts";

/**
 * Section IDs across a re-index. Concepts, chapters and cards cite sections by ID, so a section that
 * comes back with the same title on the same page keeps its ID, and the concepts found in it.
 */
export class SectionIds {
  private constructor(private readonly known: Map<string, { id: string; conceptIds: string[] }>) {}

  /** Remembers the sections of a document. Call before they are cleared. */
  static async of(db: DataContext["db"], documentId: string): Promise<SectionIds> {
    const sections = await db.section.findMany({
      where: { documentId },
      orderBy: { position: "asc" },
      select: {
        id: true,
        parentId: true,
        pageStart: true,
        title: true,
        mentions: { select: { conceptId: true } },
      },
    });
    const known = new Map<string, { id: string; conceptIds: string[] }>();
    for (const s of sections) {
      const key = keyOf(s.title, s.pageStart, s.parentId !== null);
      if (!known.has(key)) known.set(key, { id: s.id, conceptIds: s.mentions.map((m) => m.conceptId) });
    }
    return new SectionIds(known);
  }

  /** The earlier ID and mentions as data for `section.create`; empty for a new section. Each is used once. */
  take(title: string, pageStart: number, child = false) {
    const key = keyOf(title, pageStart, child);
    const old = this.known.get(key);
    if (!old) return {};
    this.known.delete(key);
    return { id: old.id, mentions: { create: old.conceptIds.map((conceptId) => ({ conceptId })) } };
  }
}

const keyOf = (title: string, page: number, child: boolean) => `${child ? "child" : "top"}:${page}:${title}`;
