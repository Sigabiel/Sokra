/**
 * Card proposals: after a session, a text model reads the transcript and writes flashcards bound to
 * the module's concepts. They are stored as proposals and only learned once the learner accepts
 * them. Concepts marked "reference" get no cards; cards the learner already has or discarded for
 * this session are shown to the model so it does not write them again.
 */
import type { SourceView } from "@sokra/shared";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { ProviderError } from "../ai/providers.ts";
import { type AiContext, generateFor } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { messageDto } from "../sessions/tutor.ts";
import { agentLanguage } from "../settings/store.ts";

const LIVE = { deletedAt: null } as const;
/** Characters of transcript sent; older turns are cut first. */
const TRANSCRIPT_BUDGET = 60_000;
const MAX_CARDS = 20;

const capped = (max: number) =>
  z
    .string()
    .trim()
    .transform((s) => s.slice(0, max));

const cardSchema = z.object({
  front: capped(600),
  back: capped(2000),
  concept: capped(200).nullish(),
  source: z.number().int().nullish(),
});

const answerSchema = z.object({
  lang: capped(12).nullish(),
  // Cards are validated one by one below: one malformed card must not discard the whole answer.
  cards: z.array(z.unknown()).transform((cards) => cards.slice(0, MAX_CARDS)),
});
export type ProposedCard = z.infer<typeof cardSchema>;

export const CARDS_PROMPT = `You write flashcards for a student after a tutoring session on a university course. The cards are reviewed with spaced repetition for months, so each one must be worth remembering and answerable on its own.

Rules:
- Cover what the session actually worked through, especially points the learner got wrong, asked about twice or found hard. Do not add material the session did not touch.
- One idea per card. The front is a precise question that has one clear answer; the back answers it in one to three sentences, with the key formula if there is one.
- Ask for understanding (why, when, how does it differ), not only for definitions. No yes/no questions, no "list all".
- Each card must make sense without the session: name the concept, never "as discussed" or "the example above".
- Formulas as LaTeX between $…$.
- Typically 4 to 10 cards; fewer if the session was short.
- "concept": the exact label from "Concepts" that the card is about, or null.
- "source": the number of the page [P1 = 1] the card's content comes from, or null.
- Never write cards for the concepts under "No cards", and do not repeat cards under "Existing cards".

Answer with JSON only:
{"lang":"<code of the output language>","cards":[{"front":"…","back":"…","concept":"…","source":1}]}`;

export interface ProposalInput {
  module: string;
  chapter: string | null;
  transcript: { role: string; text: string }[];
  concepts: string[];
  noCards: string[];
  existing: string[];
  pages: string[];
  language: { code: string; name: string } | null;
}

/** Keeps the end of the conversation when it is too long: the recent part matters most for cards. */
function fitTranscript(lines: string[]): string {
  const kept: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? "";
    if (size + line.length > TRANSCRIPT_BUDGET) {
      kept.unshift("[… earlier part of the session left out]");
      break;
    }
    kept.unshift(line);
    size += line.length;
  }
  return kept.join("\n\n");
}

export function proposalPrompt(input: ProposalInput): string {
  const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "(none)");
  const transcript = fitTranscript(
    input.transcript.map((m) => `${m.role === "user" ? "Learner" : "Tutor"}: ${m.text.trim()}`),
  );
  return [
    CARDS_PROMPT,
    outputLanguage(input.language),
    `Course: ${input.module}${input.chapter ? `\nChapter: ${input.chapter}` : ""}`,
    `Concepts:\n${list(input.concepts)}`,
    `No cards:\n${list(input.noCards)}`,
    `Existing cards:\n${list(input.existing)}`,
    `Pages shown in the session:\n${input.pages.length ? input.pages.map((p, i) => `[P${i + 1}] ${p}`).join("\n") : "(none)"}`,
    `Session:\n\n${transcript}`,
  ].join("\n\n");
}

/**
 * Validates a model answer. Cards are checked one by one, so a single malformed entry is dropped
 * instead of discarding the answer; cards without front or back and repeated fronts are dropped too.
 */
export function parseCards(text: string): { lang: string | null; cards: ProposedCard[] } | null {
  const parsed = answerSchema.safeParse(parseJsonObject(text));
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const cards: ProposedCard[] = [];
  for (const raw of parsed.data.cards) {
    const card = cardSchema.safeParse(raw);
    if (!card.success) continue;
    const { front, back } = card.data;
    const key = front.toLowerCase();
    if (!front || !back || seen.has(key)) continue;
    seen.add(key);
    cards.push(card.data);
  }
  return { lang: parsed.data.lang || null, cards };
}

export class NothingToPropose extends Error {}

/** The model answered, but not with cards this app can read (prose instead of JSON, truncated). */
export class UnreadableAnswer extends Error {}

const normalize = (s: string) => s.trim().toLowerCase();

/** Asks the background model (else the chat model) for cards from a session and stores them as proposals. */
export async function proposeCards(ctx: AiContext, sessionId: string): Promise<number> {
  const { db, deviceId } = ctx;
  const { models } = ctx.settings.get();
  const purpose = models.agent ? "agent" : models.chat ? "chat" : null;
  if (!purpose) throw new ProviderError("not_configured", "No model chosen for cards");

  const session = await db.session.findFirstOrThrow({
    where: { id: sessionId, ...LIVE },
    include: { module: true, outlineNode: { select: { title: true } } },
  });
  const messages = (
    await db.message.findMany({
      where: { sessionId, ...LIVE },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })
  ).map(messageDto);
  if (!messages.some((m) => m.role === "user") || !messages.some((m) => m.role === "assistant"))
    throw new NothingToPropose("session_empty");

  // Terms of the whole module: a session may touch concepts of other chapters.
  const terms = session.moduleId
    ? await db.moduleTerm.findMany({
        where: { ...LIVE, outlineNode: { moduleId: session.moduleId, ...LIVE } },
        orderBy: { position: "asc" },
        select: { label: true, goal: true, conceptId: true, suggested: true },
      })
    : [];
  const learnable = terms.filter((t) => t.goal !== "reference");
  const reference = terms.filter((t) => t.goal === "reference");
  const existing = await db.card.findMany({
    where: { ...LIVE, OR: [{ sessionId }, ...(session.moduleId ? [{ moduleId: session.moduleId }] : [])] },
    select: { front: true },
    // Newest first; ids break ties within the same millisecond so the list is stable.
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 200,
  });

  // Pages the tutor opened, in order of first appearance.
  const pages: SourceView[] = [];
  for (const m of messages)
    for (const a of m.activity)
      if (
        (a.tool === "show_source" || a.tool === "highlight") &&
        !pages.some((p) => p.documentId === a.source.documentId && p.page === a.source.page)
      )
        pages.push(a.source);

  const language = agentLanguage(ctx.settings.get());
  const prompt = proposalPrompt({
    module: session.module?.name ?? session.title,
    chapter: session.outlineNode?.title ?? null,
    transcript: messages,
    concepts: learnable.map((t) => t.label),
    noCards: reference.map((t) => t.label),
    existing: existing.map((c) => c.front),
    pages: pages.map((p) => `${p.documentTitle}, p. ${p.page}`),
    language,
  });
  // Text models occasionally answer in prose despite "JSON only"; one retry rescues most of those.
  const ask = async () =>
    parseCards((await generateFor(ctx, purpose, "cards", { prompt, maxOutputTokens: 8000 })).text);
  const parsed = (await ask()) ?? (await ask());
  if (!parsed) throw new UnreadableAnswer("The model's answer could not be read as cards");

  const byLabel = new Map(terms.map((t) => [normalize(t.label), t]));
  const known = new Set(existing.map((c) => normalize(c.front)));
  const contexts = session.moduleId
    ? await db.conceptContext.findMany({
        where: { moduleId: session.moduleId, ...LIVE },
        select: { id: true, conceptId: true },
      })
    : [];
  const contextOf = new Map(contexts.map((c) => [c.conceptId, c.id]));

  let created = 0;
  for (const card of parsed.cards) {
    if (known.has(normalize(card.front))) continue;
    const term = card.concept ? byLabel.get(normalize(card.concept)) : undefined;
    if (term?.goal === "reference") continue;
    const page = card.source ? pages[card.source - 1] : undefined;
    const section = page ? await sectionAt(ctx, page.documentId, page.page) : null;
    const conceptId = term?.conceptId ?? null;
    await db.card.create({
      data: {
        status: "proposed",
        moduleId: session.moduleId,
        sessionId,
        conceptId,
        conceptContextId: conceptId ? (contextOf.get(conceptId) ?? null) : null,
        sourceSectionId: section,
        front: card.front,
        back: card.back,
        lang: parsed.lang ?? language?.code ?? "und",
        deviceId,
      },
    });
    known.add(normalize(card.front));
    created++;
  }
  return created;
}

/** The narrowest section of a document that contains the page. */
async function sectionAt(ctx: AiContext, documentId: string, page: number): Promise<string | null> {
  const sections = await ctx.db.section.findMany({
    where: { documentId, pageStart: { lte: page }, pageEnd: { gte: page } },
    select: { id: true, pageStart: true, pageEnd: true },
  });
  sections.sort((a, b) => a.pageEnd - a.pageStart - (b.pageEnd - b.pageStart));
  return sections[0]?.id ?? null;
}
