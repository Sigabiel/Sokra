import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

const CODE = /(```[\s\S]*?```|`[^`\n]*`)/;
const DISPLAY = /\\\[([\s\S]+?)\\\]/g;
const INLINE = /\\\(([\s\S]+?)\\\)/g;

/**
 * Models often write LaTeX with \( … \) and \[ … \] instead of dollar signs. Markdown would eat the
 * backslashes, so these delimiters become $…$ and a $$…$$ block before parsing. Code is left alone.
 */
export function normalizeMath(text: string): string {
  return text
    .split(CODE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            .replace(DISPLAY, (_, m: string) => `\n\n$$\n${m.trim()}\n$$\n\n`)
            .replace(INLINE, (_, m: string) => `$${m.trim()}$`),
    )
    .join("");
}

/**
 * Markdown from the tutor with formulas ($…$, $$…$$, \(…\), \[…\]) rendered by KaTeX. Raw HTML in the
 * text is not rendered (react-markdown's default), so model output cannot inject markup.
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_code]:type-mono [&_strong]:font-semibold [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto">
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false }]]}>
        {normalizeMath(text)}
      </ReactMarkdown>
    </div>
  );
}
