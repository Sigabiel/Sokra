import { createCanvas } from "@napi-rs/canvas";
import { getDocument, type PDFDocumentProxy, type PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";

/** pdf.js on the server: text, page images and bookmarks. No Python needed (see implementation plan). */
export async function openPdf(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  // pdf.js takes ownership of the buffer, so hand it a copy.
  return getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
}

interface TextItem {
  str: string;
  hasEOL: boolean;
  transform: number[];
}

/** Page text with line breaks, in reading order as pdf.js reports it. */
export async function pageText(page: PDFPageProxy): Promise<string> {
  const content = await page.getTextContent();
  let text = "";
  let lastY: number | null = null;
  for (const item of content.items as TextItem[]) {
    if (!("str" in item)) continue;
    const y = item.transform[5] ?? 0;
    if (lastY !== null && Math.abs(y - lastY) > 2 && !text.endsWith("\n")) text += "\n";
    text += item.str;
    if (item.hasEOL) text += "\n";
    lastY = y;
  }
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** PNG of the page, about 1500 px wide: sharp enough for the vision model and the page viewer. */
export async function renderPage(page: PDFPageProxy): Promise<Buffer> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, 1500 / base.width) });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport }).promise;
  return canvas.encode("png");
}

export interface Bookmark {
  title: string;
  /** 1-based page number. */
  page: number;
  depth: number;
}

/** The PDF's bookmarks (outline), flattened in order. Empty when the PDF has none. */
export async function bookmarks(doc: PDFDocumentProxy): Promise<Bookmark[]> {
  const outline = await doc.getOutline();
  const result: Bookmark[] = [];
  type Item = { title: string; dest: string | unknown[] | null; items: Item[] };
  const walk = async (items: Item[], depth: number) => {
    for (const item of items) {
      try {
        const dest = typeof item.dest === "string" ? await doc.getDestination(item.dest) : item.dest;
        const ref = dest?.[0];
        if (ref && typeof ref === "object") {
          result.push({
            title: item.title.trim(),
            page: (await doc.getPageIndex(ref as Parameters<PDFDocumentProxy["getPageIndex"]>[0])) + 1,
            depth,
          });
        } else if (typeof ref === "number") {
          result.push({ title: item.title.trim(), page: ref + 1, depth });
        }
      } catch {
        // A broken bookmark is skipped; the rest still structures the document.
      }
      await walk(item.items ?? [], depth + 1);
    }
  };
  await walk((outline ?? []) as Item[], 0);
  return result;
}
