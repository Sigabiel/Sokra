/**
 * Reads an outline pasted as text, e.g. a table of contents copied from the lecture notes:
 *
 *   3 Differential calculus in ℝⁿ        numbered lines: depth from the number (3 → chapter, 3.1 → section)
 *   3.1 Partial derivatives
 *   - Partial derivative                  bullet lines (-, *, •): terms of the line above
 *   - Schwarz's theorem
 *   Optimization                          unnumbered lines: depth from indentation (2 spaces or a tab per level)
 *     Local extrema
 *
 * Numbers are dropped, because Sokra numbers the outline itself. Page numbers at the end of a
 * table-of-contents line ("Partial derivatives .... 31") are dropped too.
 */
export interface ParsedNode {
  title: string;
  terms: string[];
  children: ParsedNode[];
}

export const MAX_DEPTH = 3;

const BULLET = /^[-*•]\s+(.+)$/;
const NUMBERED = /^(?:(?:chapter|kapitel|section|abschnitt)\s+)?(\d+(?:\.\d+)*)\.?\s+(.+)$/i;
const TRAILING_PAGE = /(?:\s*\.{2,}\s*|\s+)\d{1,4}$/;

function indentLevel(line: string) {
  const indent = line.match(/^[\t ]*/)?.[0] ?? "";
  const width = [...indent].reduce((sum, ch) => sum + (ch === "\t" ? 2 : 1), 0);
  return Math.floor(width / 2);
}

export function parseOutline(text: string): ParsedNode[] {
  const roots: ParsedNode[] = [];
  /** Last node seen at each depth (0-based). */
  const stack: ParsedNode[] = [];

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    const bullet = line.match(BULLET);
    if (bullet?.[1]) {
      const owner = stack.at(-1);
      if (owner) owner.terms.push(bullet[1].trim());
      else roots.push({ title: bullet[1].trim(), terms: [], children: [] });
      continue;
    }

    const numbered = line.match(NUMBERED);
    const depth = Math.min(
      numbered?.[1] ? numbered[1].split(".").length - 1 : indentLevel(raw),
      MAX_DEPTH - 1,
      stack.length, // never deeper than one level below the previous line
    );
    const title = (numbered?.[2] ?? line).replace(TRAILING_PAGE, "").trim() || line;
    const node: ParsedNode = { title, terms: [], children: [] };

    stack.length = depth;
    const parent = stack.at(-1);
    (parent ? parent.children : roots).push(node);
    stack.push(node);
  }
  return roots;
}
