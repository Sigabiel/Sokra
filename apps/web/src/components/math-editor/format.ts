/**
 * Conversion between card text (plain text with `$…$` inline and `$$…$$` display formulas, as the
 * review renders it) and the editor's document: one paragraph per line, formulas as math nodes.
 */
import type { JSONContent } from "@tiptap/core";
import { mathParts } from "@/components/MathText.tsx";

/** \( … \) and \[ … \] as models write them become $…$ and $$…$$, kept on their line. */
function dollarDelimiters(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `$$${m.trim()}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$${m.trim()}$`);
}

const math = (latex: string, display: boolean): JSONContent => ({
  type: "math",
  attrs: { latex: latex.trim(), display },
});

export function toDoc(text: string): JSONContent {
  const paragraphs: JSONContent[][] = [[]];
  const current = () => paragraphs[paragraphs.length - 1] as JSONContent[];
  for (const part of mathParts(dollarDelimiters(text))) {
    if (part.math) {
      current().push(math(part.value, part.display));
      continue;
    }
    part.value.split("\n").forEach((line, i) => {
      if (i > 0) paragraphs.push([]);
      if (line) current().push({ type: "text", text: line });
    });
  }
  return {
    type: "doc",
    content: paragraphs.map((content) =>
      content.length ? { type: "paragraph", content } : { type: "paragraph" },
    ),
  };
}

export function fromDoc(doc: JSONContent): string {
  return (doc.content ?? [])
    .map((paragraph) => {
      const nodes = paragraph.content ?? [];
      // A formula alone on its line is a display block, written so Markdown renders it as one.
      if (nodes.length === 1 && nodes[0]?.type === "math" && nodes[0].attrs?.display)
        return `$$\n${nodes[0].attrs.latex}\n$$`;
      return nodes
        .map((node) => {
          if (node.type === "math") {
            const latex = String(node.attrs?.latex ?? "");
            return node.attrs?.display ? `$$${latex}$$` : `$${latex}$`;
          }
          return node.text ?? "";
        })
        .join("");
    })
    .join("\n")
    .trim();
}
