/**
 * Finds a quote on a PDF page and returns where it sits, so the page viewer can highlight the
 * passage the tutor talks about. Works on the PDF's text layer; pages without one (scans) yield no
 * rectangles, and the viewer then shows the quote below the page instead.
 */
import type { PageHighlight } from "@sokra/shared";
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

interface PositionedItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

/** Lowercase letters and digits only, so hyphenation, ligatures and spacing do not matter. */
function fold(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Where `quote` occurs in the concatenated item strings, as a range of folded characters. Falls back
 * to the longest prefix of whole words that occurs (at least three words), since models shorten or
 * reword the end of a quote.
 */
export function locate(items: string[], quote: string): { start: number; end: number } | null {
  const text = items.map(fold).join("");
  const words = quote.split(/\s+/).filter((w) => fold(w));
  for (let n = words.length; n >= Math.min(3, words.length); n--) {
    const needle = fold(words.slice(0, n).join(" "));
    if (!needle) continue;
    const start = text.indexOf(needle);
    if (start >= 0) return { start, end: start + needle.length };
  }
  return null;
}

export async function findOnPage(page: PDFPageProxy, quote: string): Promise<PageHighlight> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const items = (content.items as PositionedItem[]).filter((i) => "str" in i);
  const range = locate(
    items.map((i) => i.str),
    quote,
  );
  if (!range) return { rects: [] };

  const rects: PageHighlight["rects"] = [];
  let offset = 0;
  for (const item of items) {
    const length = fold(item.str).length;
    const from = offset;
    offset += length;
    if (length === 0 || offset <= range.start || from >= range.end) continue;
    // Map the item box from PDF space (origin bottom left) into viewport space (origin top left).
    const [, , , , e = 0, f = 0] = item.transform;
    const height = item.height || Math.hypot(item.transform[2] ?? 0, item.transform[3] ?? 0);
    const [x1, y1] = viewport.convertToViewportPoint(e, f + height);
    const [x2, y2] = viewport.convertToViewportPoint(e + item.width, f);
    const x = Math.min(x1 ?? 0, x2 ?? 0);
    const y = Math.min(y1 ?? 0, y2 ?? 0);
    rects.push({
      x: x / viewport.width,
      y: y / viewport.height,
      w: Math.abs((x2 ?? 0) - (x1 ?? 0)) / viewport.width,
      h: Math.abs((y2 ?? 0) - (y1 ?? 0)) / viewport.height,
    });
  }
  return { rects };
}
