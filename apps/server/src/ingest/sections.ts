/**
 * Builds sections from the pages of a document. Sections are what sessions, search and (later)
 * concepts point to, so each one has a title, a page range and its text.
 *
 * Order of preference:
 * 1. The PDF's bookmarks, if it has any.
 * 2. Numbered headings found in the text ("2.1 Partial derivatives"), skipping table-of-contents lines.
 * 3. One section per page for slides, per few pages for scripts without structure.
 */
import type { Bookmark } from "./pdf.ts";

export interface PageInput {
  page: number;
  text: string;
}

export interface BuiltSection {
  title: string;
  pageStart: number;
  pageEnd: number;
  text: string;
}

interface Heading {
  title: string;
  page: number;
}

const HEADING = /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+(\S.{1,90})$/;
const TOC_LINE = /(\.{3,}|…)\s*\d+\s*$|\s\d{1,4}$/;
const CHUNK_PAGES = 5;

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Numbered headings in the page text, in order; numbering must not jump backwards. */
export function findHeadings(pages: PageInput[]): Heading[] {
  const headings: Heading[] = [];
  let last: number[] = [];
  const compare = (a: number[], b: number[]) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] ?? -1) - (b[i] ?? -1);
      if (d !== 0) return d;
    }
    return 0;
  };
  for (const { page, text } of pages) {
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      const match = line.match(HEADING);
      if (!match?.[1] || !match[2] || TOC_LINE.test(line)) continue;
      const number = match[1].split(".").map(Number);
      if ((number[0] ?? 0) === 0 || compare(number, last) <= 0) continue;
      // Plain sentences that happen to start with a number ("3 points are needed.") end with a period.
      if (/[.:;,]$/.test(match[2])) continue;
      headings.push({ title: line, page });
      last = number;
    }
  }
  return headings;
}

/** Cuts the document text at each heading; text before the first heading becomes a front-matter section. */
function cutAtHeadings(pages: PageInput[], headings: Heading[], frontTitle: string): BuiltSection[] {
  const sorted = [...pages].sort((a, b) => a.page - b.page);
  let full = "";
  const pageAt: { offset: number; page: number }[] = [];
  for (const p of sorted) {
    pageAt.push({ offset: full.length, page: p.page });
    full += `${p.text}\n\n`;
  }
  const pageOf = (offset: number) => {
    let page = sorted[0]?.page ?? 1;
    for (const entry of pageAt) if (entry.offset <= offset) page = entry.page;
    return page;
  };

  // Find each heading in the text at or after its page and after the previous heading.
  const cuts: { offset: number; title: string; page: number }[] = [];
  let from = 0;
  for (const heading of headings) {
    const pageStart = pageAt.find((e) => e.page === heading.page)?.offset ?? 0;
    const start = Math.max(from, pageStart);
    const haystack = normalize(full.slice(start));
    const needle = normalize(heading.title);
    let offset = pageStart;
    const found = full.slice(start).toLowerCase().indexOf(heading.title.toLowerCase());
    if (found >= 0) offset = start + found;
    else if (haystack.includes(needle)) offset = start;
    // Cut at the start of the heading's line, so a number before it ("1 Metric spaces") stays with it.
    const lineStart = full.lastIndexOf("\n", offset - 1) + 1;
    if (lineStart >= pageStart) offset = lineStart;
    offset = Math.max(offset, from);
    cuts.push({ offset, title: heading.title, page: heading.page });
    from = offset + 1;
  }

  const sections: BuiltSection[] = [];
  const firstCut = cuts[0]?.offset ?? full.length;
  const front = full.slice(0, firstCut).trim();
  if (front) {
    sections.push({
      title: frontTitle,
      pageStart: sorted[0]?.page ?? 1,
      pageEnd: pageOf(firstCut - 1),
      text: front,
    });
  }
  cuts.forEach((cut, i) => {
    const end = cuts[i + 1]?.offset ?? full.length;
    const text = full.slice(cut.offset, end).trim();
    sections.push({
      title: cut.title,
      pageStart: Math.max(cut.page, pageOf(cut.offset)),
      pageEnd: Math.max(cut.page, pageOf(Math.max(cut.offset, end - 1))),
      text,
    });
  });
  return sections;
}

const firstLine = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 2)
    ?.slice(0, 90);

export function buildSections(
  pages: PageInput[],
  options: { bookmarks: Bookmark[]; kind: "script" | "slides"; title: string },
): BuiltSection[] {
  const sorted = [...pages].sort((a, b) => a.page - b.page);
  if (sorted.length === 0) return [];

  if (options.bookmarks.length > 0) {
    return cutAtHeadings(sorted, options.bookmarks, options.title);
  }
  if (options.kind === "script") {
    const headings = findHeadings(sorted);
    if (headings.length >= 2) return cutAtHeadings(sorted, headings, options.title);
  }

  const size = options.kind === "slides" ? 1 : CHUNK_PAGES;
  const sections: BuiltSection[] = [];
  for (let i = 0; i < sorted.length; i += size) {
    const chunk = sorted.slice(i, i + size);
    const start = chunk[0]?.page ?? 1;
    const end = chunk.at(-1)?.page ?? start;
    const text = chunk
      .map((p) => p.text)
      .join("\n\n")
      .trim();
    sections.push({
      title: firstLine(text) ?? `${options.title} ${start}`,
      pageStart: start,
      pageEnd: end,
      text,
    });
  }
  return sections;
}
