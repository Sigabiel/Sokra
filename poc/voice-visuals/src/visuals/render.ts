import DOMPurify from "dompurify";
import katex from "katex";
import mermaid from "mermaid";
import type { Visual } from "../../shared.ts";

mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  theme: "base",
  fontFamily: "IBM Plex Sans, sans-serif",
  themeVariables: {
    primaryColor: "#D8EEEA",
    primaryBorderColor: "#0B6E69",
    primaryTextColor: "#1A1C19",
    lineColor: "#5E6259",
    secondaryColor: "#F5E9CC",
    tertiaryColor: "#EFECE5",
    fontSize: "15px",
  },
});

/** Renders a generated visual into `el`. Generated code is untrusted: SVG is sanitized, Mermaid runs in strict mode. */
export async function renderVisual(el: HTMLElement, v: Visual) {
  el.dataset.kind = v.kind;
  if (v.kind === "svg") {
    el.innerHTML = DOMPurify.sanitize(v.code, { USE_PROFILES: { svg: true, svgFilters: true } });
  } else if (v.kind === "mermaid") {
    const { svg } = await mermaid.render(`m-${v.id}`, v.code);
    el.innerHTML = svg;
  } else {
    el.innerHTML = v.code
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => katex.renderToString(l, { displayMode: true, throwOnError: false }))
      .join("");
  }
}
