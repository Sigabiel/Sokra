/**
 * Links sections to the module outline by what they are about: a text model reads each section's
 * title, slide titles and first words and picks the outline node that covers it, across wordings and
 * languages. Without a model, or for sections its answer leaves out, the titles are compared
 * (link.ts).
 */
import { z } from "zod";
import { type AiContext, generateFor } from "../ai/run.ts";
import { linkSections, type OutlineEntry } from "./link.ts";
import { parseJsonObject } from "./structure.ts";

/** Sections per model call, so that long scripts neither overflow the prompt nor the answer. */
const BATCH = 40;
const EXCERPT = 500;
const MAX_TERMS = 12;

export interface LinkInput {
  title: string;
  text: string;
  /** Titles of the slides in a topic. */
  slides: string[];
}

export const LINK_PROMPT = `You sort the sections of a university course's material into the course outline.
For each section, pick the one outline chapter that covers its subject.

- Judge by content, not by wording: titles may be phrased differently or be in another language.
- Pick the most specific chapter that fits. If only a broader chapter covers the subject, pick that one.
- Ignore the numbers in section titles unless the subject matches too: they may count differently from the outline.
- Use null only when no chapter covers the subject.

Answer with JSON only, one entry per section, with the chapter's number as in the outline:
{"links":[{"section":1,"chapter":"2.1"},{"section":2,"chapter":null}]}`;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function linkPrompt(document: string, sections: LinkInput[], outline: OutlineEntry[]): string {
  const chapters = outline.map((o) => {
    const terms = (o.terms ?? []).slice(0, MAX_TERMS).join(", ");
    return `${o.number} ${o.title}${terms ? ` | terms: ${terms}` : ""}`;
  });
  const list = sections.map((s, i) => {
    const slides = s.slides.length > 0 ? `\n  Slides: ${oneLine(s.slides.join("; ")).slice(0, EXCERPT)}` : "";
    const text = oneLine(s.text).slice(0, EXCERPT);
    return `${i + 1}. ${s.title}${slides}${text ? `\n  Text: ${text}` : ""}`;
  });
  return [
    LINK_PROMPT,
    `Outline:\n${chapters.join("\n")}`,
    `Document: ${document}`,
    `Sections:\n${list.join("\n")}`,
  ].join("\n\n");
}

const answerSchema = z.object({
  links: z.array(
    z.object({ section: z.number().int(), chapter: z.union([z.string(), z.number()]).nullish() }),
  ),
});

/**
 * Outline node per section from a model answer: null where it found no chapter, undefined where it
 * says nothing usable (section left out, chapter that does not exist). Null if it is not the JSON
 * asked for.
 */
export function parseLinks(
  answer: string,
  count: number,
  outline: OutlineEntry[],
): (string | null | undefined)[] | null {
  const parsed = answerSchema.safeParse(parseJsonObject(answer));
  if (!parsed.success) return null;
  const byNumber = new Map(outline.map((o) => [o.number, o.id]));
  const result: (string | null | undefined)[] = Array.from({ length: count }, () => undefined);
  for (const { section, chapter } of parsed.data.links) {
    if (section < 1 || section > count) continue;
    // Tolerates "2.1 Partial derivatives" and "2.1." for "2.1".
    const number = chapter == null ? null : String(chapter).match(/\d+(?:\.\d+)*/)?.[0];
    result[section - 1] = number === null ? null : byNumber.get(number ?? "");
  }
  return result;
}

/** The model for background work, else the chat model, else none. */
export function linkPurpose(ctx: AiContext): "agent" | "chat" | null {
  const { models } = ctx.settings.get();
  return models.agent ? "agent" : models.chat ? "chat" : null;
}

/** Outline node per section, or null where none fits. Throws when the model call or its answer fails. */
export async function linkByContent(
  ctx: AiContext,
  document: string,
  sections: LinkInput[],
  outline: OutlineEntry[],
): Promise<(string | null)[]> {
  if (outline.length === 0 || sections.length === 0) return sections.map(() => null);
  const byTitle = linkSections(
    sections.map((s) => s.title),
    outline,
  );
  const purpose = linkPurpose(ctx);
  if (!purpose) return byTitle;
  const links: (string | null | undefined)[] = [];
  for (let i = 0; i < sections.length; i += BATCH) {
    const batch = sections.slice(i, i + BATCH);
    const result = await generateFor(ctx, purpose, "ingestion", {
      maxOutputTokens: 4000,
      prompt: linkPrompt(document, batch, outline),
    });
    const parsed = parseLinks(result.text, batch.length, outline);
    if (!parsed) throw new Error("The model's answer for the outline links was not the expected JSON.");
    links.push(...parsed);
  }
  return links.map((link, i) => (link === undefined ? (byTitle[i] ?? null) : link));
}

/** The same while indexing: titles decide when the model fails, so a document never fails over its links. */
export async function linkWhileIndexing(...args: Parameters<typeof linkByContent>) {
  const [, , sections, outline] = args;
  try {
    return await linkByContent(...args);
  } catch (error) {
    console.warn(`[link] ${args[1]}: ${String(error).slice(0, 300)}`);
    return linkSections(
      sections.map((s) => s.title),
      outline,
    );
  }
}
