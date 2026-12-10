import type { PageHighlight } from "@sokra/shared";
import type { PDFDocumentProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readBlob } from "./blobs.ts";
import { findOnPage } from "./find.ts";
import { openPdf } from "./pdf.ts";

/** Open PDFs kept for highlight lookups; a session usually stays on one or two documents. */
const open = new Map<string, Promise<PDFDocumentProxy>>();
const KEEP = 2;

function pdfFor(dataDir: string, blobHash: string): Promise<PDFDocumentProxy> {
  const cached = open.get(blobHash);
  if (cached) {
    open.delete(blobHash);
    open.set(blobHash, cached);
    return cached;
  }
  const loading = openPdf(readBlob(dataDir, blobHash));
  open.set(blobHash, loading);
  loading.catch(() => open.delete(blobHash));
  while (open.size > KEEP) {
    const [oldest, doc] = open.entries().next().value as [string, Promise<PDFDocumentProxy>];
    open.delete(oldest);
    void doc.then((d) => d.loadingTask.destroy()).catch(() => {});
  }
  return loading;
}

/** Rectangles of `quote` on a page of a stored PDF. */
export async function highlightOnPage(
  dataDir: string,
  blobHash: string,
  page: number,
  quote: string,
): Promise<PageHighlight> {
  const pdf = await pdfFor(dataDir, blobHash);
  if (page < 1 || page > pdf.numPages) return { rects: [] };
  const p = await pdf.getPage(page);
  try {
    return await findOnPage(p, quote);
  } finally {
    p.cleanup();
  }
}
