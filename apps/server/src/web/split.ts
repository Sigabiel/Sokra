/** One part of a saved web page: a heading with its text. Each part is a "page" of the document. */
export interface WebPart {
  title: string;
  text: string;
}

const MAX_PART = 6000;
const MIN_PART = 500;

/**
 * Splits a page's Markdown at its headings (levels 1 to 3) into parts that read well on their own
 * in the source panel and in search: short parts join the next one, long ones are cut at paragraphs.
 */
export function splitMarkdown(markdown: string, title: string): WebPart[] {
  const raw: WebPart[] = [];
  let current: WebPart = { title, text: "" };
  let inCode = false;
  for (const line of markdown.split("\n")) {
    if (line.startsWith("```")) inCode = !inCode;
    const heading = !inCode ? /^(#{1,3})\s+(.+)$/.exec(line) : null;
    if (heading) {
      if (current.text.trim()) raw.push(current);
      current = { title: (heading[2] ?? "").replace(/[*`#]/g, "").trim() || title, text: "" };
      continue;
    }
    current.text += `${line}\n`;
  }
  if (current.text.trim()) raw.push(current);

  const merged: WebPart[] = [];
  for (const part of raw) {
    const last = merged.at(-1);
    if (last && last.text.length < MIN_PART && last.text.length + part.text.length < MAX_PART) {
      last.text += `\n## ${part.title}\n\n${part.text}`;
    } else merged.push({ title: part.title, text: part.text });
  }

  const parts: WebPart[] = [];
  for (const part of merged) {
    if (part.text.length <= MAX_PART) {
      parts.push({ title: part.title, text: part.text.trim() });
      continue;
    }
    let chunk = "";
    let n = 0;
    for (const para of part.text.split(/\n\n+/)) {
      if (chunk && chunk.length + para.length > MAX_PART) {
        parts.push({ title: n++ ? `${part.title} (${n})` : part.title, text: chunk.trim() });
        chunk = "";
      }
      chunk += `${para}\n\n`;
    }
    if (chunk.trim()) parts.push({ title: n ? `${part.title} (${n + 1})` : part.title, text: chunk.trim() });
  }
  return parts.length ? parts : [{ title, text: markdown.trim() }];
}
