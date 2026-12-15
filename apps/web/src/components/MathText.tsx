import "katex/dist/katex.min.css";
import katex from "katex";
import { memo } from "react";

/** Splits text into plain parts and LaTeX parts ($…$ inline, $$…$$ display), without a regex over user text. */
export function mathParts(text: string): { math: boolean; display: boolean; value: string }[] {
  const parts: { math: boolean; display: boolean; value: string }[] = [];
  let rest = text;
  while (rest.length > 0) {
    const start = rest.indexOf("$");
    if (start < 0) break;
    const display = rest.startsWith("$$", start);
    const open = display ? 2 : 1;
    const end = rest.indexOf(display ? "$$" : "$", start + open);
    if (end < 0) break;
    if (start > 0) parts.push({ math: false, display: false, value: rest.slice(0, start) });
    parts.push({ math: true, display, value: rest.slice(start + open, end) });
    rest = rest.slice(end + open);
  }
  if (rest) parts.push({ math: false, display: false, value: rest });
  return parts;
}

/**
 * Text with formulas rendered by KaTeX. Formulas that fail to parse show as their source. Memoized, so
 * a parent re-rendering (e.g. on each keystroke in the chat input) does not run KaTeX again.
 */
export const MathText = memo(function MathText({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className}>
      {mathParts(text).map((part, i) =>
        part.math ? (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
            key={i}
            // biome-ignore lint/security/noDangerouslySetInnerHtml: KaTeX output with trust off and errors as text
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(part.value, {
                displayMode: false,
                throwOnError: false,
                trust: false,
                output: "html",
              }),
            }}
          />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string, never reordered
          <span key={i}>{part.value}</span>
        ),
      )}
    </span>
  );
});
