/**
 * Turns an HTML page into readable Markdown without a DOM: the main content (article or main
 * element when there is one), headings, paragraphs, lists, code and tables as text. Navigation,
 * scripts, styles, forms and footers are dropped. Good enough for documentation and articles;
 * Ollama's reader does better when a key is set.
 */

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  laquo: "«",
  raquo: "»",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  copy: "©",
  times: "×",
  middot: "·",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === "#") {
      const n = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}

const DROP = [
  "script",
  "style",
  "noscript",
  "svg",
  "template",
  "iframe",
  "nav",
  "footer",
  "form",
  "aside",
  "button",
];

function inner(html: string, tag: string): string | null {
  const open = html.search(new RegExp(`<${tag}[\\s>]`, "i"));
  if (open < 0) return null;
  const close = html.toLowerCase().lastIndexOf(`</${tag}>`);
  return close > open ? html.slice(open, close) : null;
}

export function htmlTitle(html: string): string {
  const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1];
  const clean = (s: string | undefined) =>
    decodeEntities((s ?? "").replace(/<[^>]+>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
  return clean(h1) || clean(t);
}

export function htmlToMarkdown(html: string): string {
  let body = html.replace(/<!--[\s\S]*?-->/g, "");
  body = inner(body, "article") ?? inner(body, "main") ?? inner(body, "body") ?? body;
  for (const tag of DROP) body = body.replace(new RegExp(`<${tag}[\\s>][\\s\\S]*?</${tag}>`, "gi"), "");
  body = body.replace(/<header[\s>][\s\S]*?<\/header>/gi, (h) => (/<h1/i.test(h) ? h : ""));

  // Code blocks keep their line breaks.
  const blocks: string[] = [];
  body = body.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (_, code: string) => {
    blocks.push(decodeEntities(code.replace(/<[^>]+>/g, "")).replace(/\n+$/, ""));
    return `\n\n\uE000${blocks.length - 1}\uE000\n\n`;
  });

  body = body
    .replace(
      /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_, n: string, t: string) => `\n\n${"#".repeat(Number(n))} ${t}\n\n`,
    )
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|section|ul|ol|table|blockquote|dl|figure)>/gi, "\n\n")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(tr|dt|dd|figcaption)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (_, c: string) => `\`${c.replace(/<[^>]+>/g, "")}\``)
    .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, (_, _t: string, c: string) => `**${c}**`)
    .replace(/<[^>]+>/g, "");

  const text = decodeEntities(body)
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\uE000(\d+)\uE000/g, (_, i: string) => `\`\`\`\n${blocks[Number(i)]}\n\`\`\``)
    .trim();
  // Drop lines that are only a bullet or a table separator left over from removed markup.
  return text
    .split("\n")
    .filter((l) => !/^(-|\|)\s*$/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

/**
 * Inline HTML that a reader left in Markdown (Ollama's web_fetch keeps e.g. `<sup>[1]</sup>`):
 * footnote markers go, line breaks become newlines, any other tag is dropped and its text kept.
 * Code spans and fenced blocks stay as they are.
 */
export function stripInlineHtml(markdown: string): string {
  return markdown
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/<sup[^>]*>\s*\[?[\w\s.,–-]{0,24}\]?\s*<\/sup>/gi, "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<\/?[a-z][\w-]*(\s[^<>]*)?\/?>/gi, ""),
    )
    .join("");
}
