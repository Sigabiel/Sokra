import type { AiContext } from "../ai/run.ts";
import { type SearchRow, searchSections } from "../ingest/search.ts";
import type { SemanticIndex } from "./index.ts";

/** Reciprocal rank fusion constant: damps the difference between the first few ranks. */
const RRF_K = 60;

function snippetAt(text: string, start: number) {
  const from = Math.max(0, start);
  const piece = text
    .slice(from, from + 220)
    .replace(/\s+/g, " ")
    .trim();
  return `${from > 0 ? "…" : ""}${piece}${from + 220 < text.length ? "…" : ""}`;
}

/**
 * Search over sections that combines full text (exact terms, notation) with vectors (meaning,
 * other languages) by reciprocal rank fusion. Without semantic search it is the full-text search
 * alone. A full-text query where every word must match counts fully; the any-word fallback half.
 */
export async function hybridSearch(
  ctx: AiContext,
  semantic: SemanticIndex | undefined,
  query: string,
  options: { moduleId?: string; limit: number },
): Promise<SearchRow[]> {
  let fts = await searchSections(ctx.db, query, 60);
  let ftsWeight = 1;
  if (fts.length === 0) {
    fts = await searchSections(ctx.db, query, 60, true);
    ftsWeight = 0.5;
  }
  const vectors = semantic ? await semantic.search(query, "section", 40, options.moduleId) : [];
  if (vectors.length === 0) return fts.slice(0, options.limit);

  const scores = new Map<string, number>();
  const add = (id: string, rank: number, weight: number) =>
    scores.set(id, (scores.get(id) ?? 0) + weight / (RRF_K + rank));
  fts.forEach((row, i) => {
    add(row.sectionId, i, ftsWeight);
  });
  // Several chunks of one section: its best chunk counts.
  const firstChunk = new Map<string, { rank: number; start: number }>();
  vectors.forEach((hit, i) => {
    if (!firstChunk.has(hit.refId)) firstChunk.set(hit.refId, { rank: i, start: hit.start });
  });
  for (const [id, { rank }] of firstChunk) add(id, rank, 1);

  const ranked = [...scores].sort((a, b) => b[1] - a[1]).slice(0, options.limit);
  const byFts = new Map(fts.map((r) => [r.sectionId, r]));
  const missing = ranked.map(([id]) => id).filter((id) => !byFts.has(id));
  const sections = missing.length
    ? await ctx.db.section.findMany({
        where: { id: { in: missing } },
        select: { id: true, documentId: true, title: true, text: true },
      })
    : [];
  const byId = new Map(sections.map((s) => [s.id, s]));
  return ranked.flatMap(([id]) => {
    const row = byFts.get(id);
    if (row) return [row];
    const s = byId.get(id);
    if (!s) return [];
    return [
      {
        sectionId: s.id,
        documentId: s.documentId,
        title: s.title,
        snippet: snippetAt(s.text, firstChunk.get(id)?.start ?? 0),
      },
    ];
  });
}
