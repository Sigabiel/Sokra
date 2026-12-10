import type { PrismaClient } from "../generated/prisma/client.ts";

/**
 * Full-text search over sections with SQLite FTS5. The index is derived data: it is created at
 * start (not in a Prisma migration, which would treat FTS shadow tables as drift) and rebuilt per
 * document whenever that document is indexed.
 */
export async function ensureSearchIndex(db: PrismaClient) {
  await db.$executeRawUnsafe(
    `CREATE VIRTUAL TABLE IF NOT EXISTS section_fts USING fts5(
       section_id UNINDEXED, document_id UNINDEXED, title, text,
       tokenize = 'unicode61 remove_diacritics 2'
     )`,
  );
}

export async function indexSections(
  db: PrismaClient,
  documentId: string,
  sections: { id: string; title: string; text: string }[],
) {
  await db.$executeRaw`DELETE FROM section_fts WHERE document_id = ${documentId}`;
  for (const s of sections) {
    await db.$executeRaw`INSERT INTO section_fts (section_id, document_id, title, text) VALUES (${s.id}, ${documentId}, ${s.title}, ${s.text})`;
  }
}

export async function dropFromIndex(db: PrismaClient, documentId: string) {
  await db.$executeRaw`DELETE FROM section_fts WHERE document_id = ${documentId}`;
}

/** Marks around hits in snippets; the web app turns them into <mark>. */
export const HIT_START = "\u0002";
export const HIT_END = "\u0003";

/**
 * Turns free text into an FTS5 query: every word must appear, the last one as a prefix. With
 * `any`, one word is enough (bm25 still ranks sections with more of them first).
 */
export function ftsQuery(input: string, any = false): string | null {
  const terms = input
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 12);
  if (terms.length === 0) return null;
  if (any) return terms.map((t) => `"${t}"*`).join(" OR ");
  return terms.map((t, i) => `"${t}"${i === terms.length - 1 ? "*" : ""}`).join(" ");
}

export interface SearchRow {
  sectionId: string;
  documentId: string;
  title: string;
  snippet: string;
}

export async function searchSections(
  db: PrismaClient,
  query: string,
  limit = 30,
  any = false,
): Promise<SearchRow[]> {
  const match = ftsQuery(query, any);
  if (!match) return [];
  return db.$queryRaw<SearchRow[]>`
    SELECT section_id AS sectionId, document_id AS documentId, title,
           snippet(section_fts, 3, ${HIT_START}, ${HIT_END}, '…', 16) AS snippet
    FROM section_fts WHERE section_fts MATCH ${match}
    ORDER BY bm25(section_fts, 0, 0, 5, 1) LIMIT ${limit}`;
}
