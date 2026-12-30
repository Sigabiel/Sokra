import type { Element, ElementContent, Root } from "hast";

/** As long as `--duration-base`, plus a margin: after that a word needs no animation any more. */
const FADE_MS = 300;
/** An unclosed `$` this far back is a dollar sign, not a formula being written. */
const MAX_INLINE_MATH = 160;

const CLOSED_CODE = /```[\s\S]*?```|`[^`\n]+`/g;
const blank = (m: string) => " ".repeat(m.length);

/**
 * The part of a growing answer that can be shown without flicker: a formula stays back until it is
 * closed (raw LaTeX would flash first), and bold text that is still being written is closed already.
 */
export function showable(text: string): string {
  // Code is blanked out, so dollars and stars in it do not count.
  const plain = text.replace(CLOSED_CODE, blank);
  if (plain.includes("```")) return text;
  let end = text.length;
  const math = plain.replace(/\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)/g, blank);
  for (const open of ["$$", "\\[", "\\("]) {
    const at = math.indexOf(open);
    if (at >= 0) end = Math.min(end, at);
  }
  const line = math.lastIndexOf("\n") + 1;
  const dollar = /(?<!\\)\$/.exec(math.slice(line).replace(/\$[^$\n]+\$/g, blank));
  if (dollar && text.length - line - dollar.index < MAX_INLINE_MATH) end = Math.min(end, line + dollar.index);

  const shown = text.slice(0, end);
  const lastLine = plain.slice(0, end).slice(plain.slice(0, end).lastIndexOf("\n") + 1);
  if ((lastLine.match(/\*\*/g)?.length ?? 0) % 2 === 0) return shown;
  const trimmed = shown.trimEnd();
  return trimmed.endsWith("**") ? trimmed.slice(0, -2) : `${trimmed}**`;
}

const isFormula = (node: Element) => {
  const classes = node.properties.className;
  return Array.isArray(classes) && classes.some((c) => c === "katex" || c === "katex-display");
};

/**
 * Wraps the words of an answer in spans that fade in when they first appear. `born` remembers when
 * each word came, so words that are already visible do not fade again when Markdown rebuilds a block.
 */
export function rehypeFadeWords(born: number[]) {
  return () => (tree: Root) => {
    const now = performance.now();
    let index = 0;
    const isNew = () => {
      const at = index++;
      born[at] ??= now;
      return now - born[at] < FADE_MS;
    };
    const visit = (node: Root | Element) => {
      node.children = node.children.flatMap((child): ElementContent[] => {
        if (child.type === "text") {
          if (!child.value.trim()) return [child];
          return child.value.split(/(?<=\s)(?=\S)/).map((word) =>
            word.trim()
              ? {
                  type: "element",
                  tagName: "span",
                  properties: isNew() ? { className: ["animate-fade-in"] } : {},
                  children: [{ type: "text", value: word }],
                }
              : { type: "text", value: word },
          );
        }
        if (child.type !== "element") return [child as ElementContent];
        if (isFormula(child)) {
          const classes = child.properties.className as string[];
          if (isNew()) child.properties.className = [...classes, "animate-fade-in"];
        } else if (child.tagName !== "pre") visit(child);
        return [child];
      });
    };
    visit(tree);
  };
}
