import type { Visual } from "../../shared.ts";

/**
 * Generated HTML is untrusted. It runs in an iframe with `sandbox="allow-scripts"` and no
 * `allow-same-origin`, so it gets an opaque origin: it cannot touch the parent page, cookies
 * or storage. The CSP blocks every network request; only inline CSS/JS and data: URIs work.
 */
const CSP = [
  "<meta charset=\"utf-8\">",
  "<meta http-equiv=\"Content-Security-Policy\" content=\"",
  "default-src 'none'; ",
  "style-src 'unsafe-inline'; ",
  "script-src 'unsafe-inline'; ",
  "img-src data: blob:; ",
  "font-src data:; ",
  "media-src data: blob:; ",
  "connect-src 'none'",
  "\">",
].join("");

/** The model usually returns a whole document; repair it into one with our CSP in <head>. */
function toDocument(html: string): string {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + CSP);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${CSP}</head>`);
  return `<!doctype html><html><head>${CSP}</head><body>${html}</body></html>`;
}

export function renderVisual(el: HTMLElement, v: Visual, variant: "full" | "thumb" = "full") {
  const frame = document.createElement("iframe");
  frame.className = variant === "thumb" ? "visual-frame is-thumb" : "visual-frame";
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.setAttribute("title", v.title);
  if (variant === "thumb") frame.tabIndex = -1;
  frame.srcdoc = toDocument(v.html);
  el.replaceChildren(frame);
}
