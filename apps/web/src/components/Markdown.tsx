import "katex/dist/katex.min.css";
import ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";

/**
 * Markdown from the tutor with formulas ($…$, $$…$$) rendered by KaTeX. Raw HTML in the text is not
 * rendered (react-markdown's default), so model output cannot inject markup.
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2 [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc [&_code]:type-mono [&_strong]:font-semibold [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto">
      <ReactMarkdown remarkPlugins={[remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false }]]}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
