import type { Element, ElementContent, Root } from "hast";

/** Words that arrive together start their fade this far apart, so they do not pop up as one block. */
const WORD_GAP_MS = 25;
/** The most a word waits for the ones before it. */
const MAX_DELAY_MS = 150;
/** An unclosed `$` or backtick this far back is just that character, not a formula or code being written. */
const MAX_INLINE = 160;

const CLOSED_CODE = /```[\s\S]*?```|`[^`\n]+`/g;
const blank = (m: string) => " ".repeat(m.length);

/**
 * The part of a growing answer that can be shown without flicker: formulas and inline code stay back
 * until they are closed (raw LaTeX would flash first), and bold text that is still being written is closed already.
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
  const open = /(?<!\\)[$`]/.exec(math.slice(line).replace(/\$[^$\n]+\$/g, blank));
  if (open && text.length - line - open.index < MAX_INLINE) end = Math.min(end, line + open.index);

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
 * Wraps words, formulas and inline code in `<fade-word>`, which Markdown renders as a span that fades
 * in. `born` remembers when each one's fade starts, so a word whose block Markdown rebuilds (a line
 * that turns out to be a table) carries on where it was instead of fading again.
 */
export function rehypeFadeWords(born: number[]) {
  return () => (tree: Root) => {
    const now = performance.now();
    let index = 0;
    const fade = (child: ElementContent): Element => {
      const at = index++;
      born[at] ??= Math.min(Math.max(now, (born[at - 1] ?? 0) + WORD_GAP_MS), now + MAX_DELAY_MS);
      return { type: "element", tagName: "fade-word", properties: { born: born[at] }, children: [child] };
    };
    const visit = (node: Root | Element) => {
      node.children = node.children.flatMap((child): ElementContent[] => {
        if (child.type === "text") {
          if (!child.value.trim()) return [child];
          return child.value
            .split(/(?<=\s)(?=\S)/)
            .map((value) => (value.trim() ? fade({ type: "text", value }) : { type: "text", value }));
        }
        if (child.type !== "element") return [child as ElementContent];
        if (isFormula(child) || child.tagName === "code") return [fade(child)];
        if (child.tagName !== "pre") visit(child);
        return [child];
      });
    };
    visit(tree);
  };
}
