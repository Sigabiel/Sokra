/**
 * Structure for documents without one of their own (slide decks): which slides belong to a common
 * topic, and which slides only frame the lecture (title, learning outcomes, recap, reading list).
 * A text model proposes the plan from the slide titles; without a model, a heuristic does.
 */
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";

export type SectionRole = "content" | "frame";

export interface SlideInfo {
  page: number;
  title: string;
  text: string;
}

export interface StructurePlan {
  topics: { title: string; start: number; end: number }[];
  frame: number[];
}

/** Strips Markdown and list markers that vision models put around titles ("# Title", "**Title**"). */
export function cleanTitle(line: string): string {
  return line
    .trim()
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*•]\s+/, "")
    .replace(/^(\*\*|__)(.*)\1$/, "$2")
    .replace(/^\*(.*)\*$/, "$1")
    .trim();
}

const FRAME_TITLES = [
  // English
  /^learning (outcomes|objectives|goals)\b/,
  /^(today'?s )?(agenda|outline|overview|contents|table of contents)$/,
  /^(recap|summary|wrap[- ]?up|conclusions?|(key )?take[- ]?aways?)( and .*| of (today|this|the) .*)?$/,
  /^(suggested |further |recommended )?(reading|literature|references|bibliography)\b/,
  /^(source|image|figure)s? (acknowledg(e)?ments?|credits?)\b/,
  /^acknowledg(e)?ments?\b/,
  /^(questions\??|thank you\b|thanks\b|q ?& ?a)/,
  /^(practice|assignments?|exercises?|homework)( and [a-z ]+)?( connections)?$/,
  /^practice and assignment/,
  /^next (time|week|session|lecture)\b/,
  // German
  /^lernziele\b/,
  /^(agenda|gliederung|inhalt|inhaltsverzeichnis|überblick|übersicht)$/,
  /^(zusammenfassung|rückblick|wiederholung|fazit)( und .*| der (vorlesung|sitzung|letzten) .*)?$/,
  /^(literatur|quellen|weiterführende literatur|bildquellen|quellenangaben?)\b/,
  /^(fragen\??|vielen dank\b|danke\b)/,
  /^(übungs?(aufgaben|blatt)?|hausaufgaben?)$/,
  /^(nächste (woche|vorlesung|sitzung))\b/,
];

export function isFrameTitle(title: string): boolean {
  const t = cleanTitle(title)
    .toLowerCase()
    .replace(/[.:]+$/, "");
  return FRAME_TITLES.some((re) => re.test(t));
}

/** Text before ": " in titles like "Worked receiver: solution", the shared part of a slide series. */
function seriesKey(title: string): string | null {
  const i = title.indexOf(": ");
  return i > 2 ? title.slice(0, i).trim().toLowerCase() : null;
}

/**
 * Plan without a model: the first slide and slides with frame titles are frame; consecutive slides
 * whose titles share a prefix before ": " form a topic.
 */
export function heuristicPlan(slides: SlideInfo[]): StructurePlan {
  const frame = slides
    .filter((s, i) => (i === 0 && slides.length > 3) || isFrameTitle(s.title))
    .map((s) => s.page);
  const topics: StructurePlan["topics"] = [];
  let i = 0;
  while (i < slides.length) {
    const first = slides[i];
    const key = first ? seriesKey(first.title) : null;
    let j = i + 1;
    while (key && j < slides.length && seriesKey(slides[j]?.title ?? "") === key) j++;
    if (first && key && j - i >= 2) {
      const title = first.title.slice(0, first.title.indexOf(": "));
      topics.push({ title, start: first.page, end: slides[j - 1]?.page ?? first.page });
    }
    i = j;
  }
  return { topics, frame };
}

const planSchema = z.object({
  topics: z
    .array(z.object({ title: z.string().min(1).max(120), start: z.number().int(), end: z.number().int() }))
    .max(60),
  frame: z.array(z.number().int()).max(500),
});

/**
 * Checks a plan from a model against the slides: topics in order, inside the deck, not overlapping;
 * frame pages that exist. Returns null when the plan is unusable.
 */
export function validatePlan(raw: unknown, slides: SlideInfo[]): StructurePlan | null {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return null;
  const pages = new Set(slides.map((s) => s.page));
  const topics = [...parsed.data.topics].sort((a, b) => a.start - b.start);
  let last = 0;
  for (const t of topics) {
    if (t.start > t.end || t.start <= last || !pages.has(t.start) || !pages.has(t.end)) return null;
    last = t.end;
  }
  return {
    topics: topics.map((t) => ({ ...t, title: cleanTitle(t.title) })),
    frame: [...new Set(parsed.data.frame.filter((p) => pages.has(p)))],
  };
}

export const STRUCTURE_PROMPT = `You structure a lecture slide deck for a study app.
Below are the slides with their number, title and first words.

1. Group consecutive slides that explain one topic into topics (typically 2 to 8 slides each). Give each topic a short title in the output language. A slide may stay on its own if it fits no group.
2. List the slides that only frame the lecture and hold nothing to learn: title slide, agenda, learning outcomes, recap or summary, reading list, source acknowledgements, organisational notes. Worked examples and exercises with content are not frame.
{outline}
Answer with JSON only, no prose:
{"topics":[{"title":"…","start":3,"end":9}],"frame":[1,2,31]}`;

/** Builds the prompt for the structure model. */
export function structurePrompt(
  slides: SlideInfo[],
  outline: string[],
  language: { code: string; name: string } | null = null,
): string {
  const list = slides
    .map((s) => {
      const lines = s.text.split("\n").map(cleanTitle);
      const body = lines
        .slice(lines.indexOf(s.title) + 1)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 160);
      return `${s.page}. ${s.title}${body ? ` | ${body}` : ""}`;
    })
    .join("\n");
  const outlineHint =
    outline.length > 0
      ? `\nThe course outline has these chapters; topics may follow them but need not:\n${outline.join("\n")}\n`
      : "";
  return `${STRUCTURE_PROMPT.replace("{outline}", outlineHint)}\n\n${outputLanguage(language)}\n\nSlides:\n${list}`;
}

/**
 * Whether the backslash at `index` starts a JSON escape the model meant, rather than a LaTeX command
 * it forgot to escape. `\omega`, `\frac` and `\mathbf` are not escapes at all; `\theta` and `\beta`
 * would silently become a tab or a backspace, so a control-character escape only counts when no
 * letter follows it.
 */
function isEscape(body: string, index: number): boolean {
  const next = body[index + 1];
  if (next === undefined) return false;
  if (next === '"' || next === "\\" || next === "/" || next === "n" || next === "r") return true;
  if (next === "u") return /^[0-9a-fA-F]{4}$/.test(body.slice(index + 2, index + 6));
  return "tbf".includes(next) && !/[a-zA-Z]/.test(body[index + 2] ?? " ");
}

/** Doubles every backslash the model left unescaped, so LaTeX survives instead of turning into junk. */
function escapeLatex(body: string): string {
  let out = "";
  for (let i = 0; i < body.length; i++) {
    const char = body[i];
    if (char !== "\\") {
      out += char;
    } else if (isEscape(body, i)) {
      // Copy the escape whole, so a correct `\\` is not turned into three backslashes.
      out += body.slice(i, i + 2);
      i++;
    } else {
      out += "\\\\";
    }
  }
  return out;
}

/**
 * Index of the `}` that closes the object opened at `start`, skipping braces inside strings (a
 * model's prose after the answer may well contain `{` and `}` in LaTeX). -1 if it never closes.
 */
function objectEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === "\\") i++;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "{") {
      depth++;
    } else if (char === "}" && --depth === 0) {
      return i;
    }
  }
  return -1;
}

function parseSlice(text: string, start: number, end: number): unknown {
  try {
    return JSON.parse(escapeLatex(text.slice(start, end + 1)));
  } catch {
    return null;
  }
}

/**
 * Pulls the first JSON object out of a model answer (which may wrap it in a code fence and add
 * prose before or after it). Only the object itself is read, so prose cannot break the parse.
 */
export function parseJsonObject(text: string): unknown {
  for (let start = text.indexOf("{"); start >= 0; start = text.indexOf("{", start + 1)) {
    const end = objectEnd(text, start);
    if (end <= start) continue;
    const parsed = parseSlice(text, start, end);
    if (parsed !== null) return parsed;
  }
  // Nothing balanced parses (e.g. a truncated answer): try the widest slice.
  const start = text.indexOf("{");
  const last = text.lastIndexOf("}");
  return start >= 0 && last > start ? parseSlice(text, start, last) : null;
}
