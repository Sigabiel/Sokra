import "katex/dist/katex.min.css";
import { memo, type ReactNode, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { rehypeFadeWords, showable } from "@/components/streamingMarkdown.ts";
import { cn } from "@/lib/utils.ts";

const CODE = /(```[\s\S]*?```|`[^`\n]*`)/;
const DISPLAY = /\\\[([\s\S]+?)\\\]/g;
const INLINE = /\\\(([\s\S]+?)\\\)/g;
const TABLE_ROW = /^\s*\|/;
const DOLLAR_MATH = /(\$\$?)([^$\n]+?)\1/g;

/** Whether the character at `offset` sits on a line that starts a table row. */
function inTableRow(text: string, offset: number): boolean {
  return TABLE_ROW.test(text.slice(text.lastIndexOf("\n", offset - 1) + 1));
}

/** A `|` inside math would end a table cell, so math in table rows uses \vert and \Vert instead. */
function escapeTablePipes(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      TABLE_ROW.test(line)
        ? line.replace(
            DOLLAR_MATH,
            (_, d: string, m: string) =>
              `${d}${m.replace(/\\\|/g, "\\Vert ").replace(/(?<!\\)\|/g, "\\vert ")}${d}`,
          )
        : line,
    )
    .join("\n");
}

/**
 * Models often write LaTeX with \( … \) and \[ … \] instead of dollar signs. Markdown would eat the
 * backslashes, so these delimiters become $…$ and a $$…$$ block before parsing. Inside a table row,
 * display math stays inline so it does not break the row, and pipes in math are escaped so they do not
 * split cells. Code is left alone.
 */
export function normalizeMath(text: string): string {
  return text
    .split(CODE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : escapeTablePipes(
            part
              .replace(DISPLAY, (_, m: string, offset: number, all: string) =>
                inTableRow(all, offset) ? `$${m.trim()}$` : `\n\n$$\n${m.trim()}\n$$\n\n`,
              )
              .replace(INLINE, (_, m: string) => `$${m.trim()}$`),
          ),
    )
    .join("");
}

const TABLE_CLASSES = [
  "[&_table]:w-max [&_table]:min-w-full [&_table]:border-collapse [&_table]:border-hidden",
  "[&_th]:border [&_th]:border-border [&_th]:bg-muted [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold",
  "[&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-top",
].join(" ");

/** A word of a growing answer. Its place in the fade is set once, on mount; later renders leave it alone. */
function FadeWord({ born, children }: { born: number; children?: ReactNode }) {
  const [delay] = useState(() => Math.round(born - performance.now()));
  return (
    <span className="animate-word-in" style={{ animationDelay: `${delay}ms` }}>
      {children}
    </span>
  );
}

const COMPONENTS: Components = {
  table: ({ node: _node, ...props }) => (
    <div className="max-w-full overflow-x-auto rounded-md border border-border">
      <table {...props} />
    </div>
  ),
};

/** While streaming, bullets and table frames fade in like the words. */
const STREAMING_COMPONENTS = {
  li: ({ node: _node, className, ...props }) => (
    <li {...props} className={cn(className, "animate-word-in")} />
  ),
  table: ({ node: _node, ...props }) => (
    <div className="max-w-full animate-word-in overflow-x-auto rounded-md border border-border">
      <table {...props} />
    </div>
  ),
  "fade-word": FadeWord,
} as Components;

/**
 * Markdown from the tutor with formulas ($…$, $$…$$, \(…\), \[…\]) rendered by KaTeX, plus GitHub
 * tables, strikethrough and task lists. Raw HTML in the text is not rendered (react-markdown's default),
 * so model output cannot inject markup. Memoized: parsing and KaTeX are costly, and chat views re-render
 * on every keystroke in the input. `streaming`: the text is still growing; new words fade in and
 * unfinished formulas wait until they are complete.
 */
export const Markdown = memo(function Markdown({
  text,
  streaming = false,
}: {
  text: string;
  streaming?: boolean;
}) {
  const [fadeWords] = useState(() => rehypeFadeWords([]));
  return (
    <div
      className={`flex flex-col gap-2 [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_code]:type-mono [&_strong]:font-semibold [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto ${TABLE_CLASSES}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false }], ...(streaming ? [fadeWords] : [])]}
        components={streaming ? STREAMING_COMPONENTS : COMPONENTS}
      >
        {normalizeMath(streaming ? showable(text) : text)}
      </ReactMarkdown>
    </div>
  );
});
