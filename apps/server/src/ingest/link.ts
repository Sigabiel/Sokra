/**
 * Hangs sections off the module's outline by their titles, the fallback when no text model can link
 * them by content (content-link.ts). The professor's numbering is the strongest signal
 * ("2.1 …" goes to outline node 2.1); otherwise the titles are compared word by word.
 */
export interface OutlineEntry {
  id: string;
  /** "2.1", as the module view numbers it. */
  number: string;
  title: string;
  /** Terms of the node, as a hint to what it covers. */
  terms?: string[];
}

const STOP = new Set([
  "the",
  "a",
  "an",
  "of",
  "in",
  "and",
  "der",
  "die",
  "das",
  "und",
  "im",
  "in",
  "von",
  "zur",
  "zum",
]);

export function words(s: string): Set<string> {
  return new Set(
    s
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/^\s*(?:chapter|kapitel|section|abschnitt)?\s*\d+(?:\.\d+)*\.?\s*/, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

function similarity(a: Set<string>, b: Set<string>) {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

const numberOf = (title: string) => title.match(/^\s*(?:chapter|kapitel)?\s*(\d+(?:\.\d+)*)/i)?.[1];

/**
 * Best outline node per section title, or null when nothing fits well enough. A numbered section
 * without its own match falls back to its parent's node ("4.2 …" goes where "4 …" went), so
 * subsections the professor's outline doesn't list still hang off the right chapter.
 */
export function linkSections(titles: string[], outline: OutlineEntry[]): (string | null)[] {
  const direct = matchTitles(titles, outline);
  const byNumber = new Map<string, string>();
  titles.forEach((title, i) => {
    const number = numberOf(title);
    const link = direct[i];
    if (number && link) byNumber.set(number, link);
  });
  return direct.map((link, i) => {
    if (link) return link;
    let number = numberOf(titles[i] ?? "");
    while (number?.includes(".")) {
      number = number.slice(0, number.lastIndexOf("."));
      const parent = byNumber.get(number);
      if (parent) return parent;
    }
    return null;
  });
}

function matchTitles(titles: string[], outline: OutlineEntry[]): (string | null)[] {
  const entries = outline.map((o) => ({ ...o, words: words(o.title) }));
  return titles.map((title) => {
    const own = words(title);
    let best: { id: string; score: number } | null = null;
    for (const entry of entries) {
      const sim = similarity(own, entry.words);
      // A matching number only counts together with some shared words: the PDF's numbering
      // can differ from the outline's when the professor starts at chapter 0 or skips one.
      const number = numberOf(title);
      const score = sim + (number && number === entry.number && sim > 0 ? 0.5 : 0);
      if (!best || score > best.score) best = { id: entry.id, score };
    }
    return best && best.score >= 0.6 ? best.id : null;
  });
}
