/**
 * Concept extraction: turns the indexed material of a module into proposed concepts, one outline
 * chapter at a time. A text model reads the content sections linked to the chapter (frame sections
 * never; the lecture's learning outcomes only as a hint) and proposes concepts. Each proposal becomes
 * a suggested term in that chapter without a learning goal, linked to a concept in the knowledge base
 * (an existing one when the name matches) with the module's view of it and its source sections. The
 * learner then sets a goal, renames or deletes; deleted suggestions are not proposed again.
 */
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { type AiContext, generateFor } from "../ai/run.ts";
import { syncDefinitionCards } from "../cards/definitions.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { initialTermState } from "../lectures/states.ts";
import { agentLanguage } from "../settings/store.ts";

/** Characters of section text sent per chapter; longer chapters are cut evenly across sections. */
const CHAPTER_BUDGET = 40_000;
const LIVE = { deletedAt: null } as const;

export interface ChapterInput {
  nodeId: string;
  number: string;
  title: string;
  sections: { id: string; title: string; text: string }[];
}

export interface ExtractionStatus {
  state: "idle" | "running" | "done" | "failed";
  chaptersDone: number;
  chaptersTotal: number;
  proposed: number;
  error: string | null;
}

/** Text as the answer has it, cut to what the database and the UI expect instead of rejecting it. */
const capped = (max: number) =>
  z
    .string()
    .trim()
    .transform((s) => s.slice(0, max));
/** A list from the answer, cut to `max` entries for the same reason. */
const atMost = <T extends z.ZodTypeAny>(item: T, max: number) =>
  z
    .array(item)
    .transform((items) => items.slice(0, max))
    .optional();

const proposalSchema = z.object({
  lang: capped(12).optional(),
  concepts: z.array(
    z.object({
      name: capped(120),
      aliases: atMost(capped(120), 10),
      definition: capped(400).optional(),
      inContext: capped(1200).optional(),
      notation: capped(200).nullish(),
      sections: atMost(z.number().int(), 50),
      examRelevant: z.boolean().optional(),
      existing: capped(120).nullish(),
    }),
  ),
});
export type Proposal = z.infer<typeof proposalSchema>["concepts"][number];

export const EXTRACTION_PROMPT = `You help a student learn a university course. From the lecture material of one chapter, list the concepts worth learning: definitions, laws, theorems, methods, quantities and named effects. Leave out organisational content, examples that only illustrate, and generic words.

For each concept give:
- "name": the usual name, short (e.g. "BRDF", "Snell's law"), in the output language.
- "aliases": other names or spellings, including the name used in the material if it differs.
- "definition": one context-free sentence.
- "inContext": two or three sentences on how this chapter uses it, with formulas as LaTeX ($…$).
- "notation": the symbol or formula, if any.
- "sections": the numbers [S1 = 1] of the sections that explain it.
- "examRelevant": true if the learning outcomes ask for it.
- "existing": the exact name from "Known concepts" or "Terms already in this chapter" if it is the same concept, else null.

Typically 3 to 12 concepts per chapter. Do not repeat a concept under two names. Never propose the names under "Rejected".

Answer with JSON only:
{"lang":"<code of the output language>","concepts":[{"name":"…","aliases":[],"definition":"…","inContext":"…","notation":null,"sections":[1],"examRelevant":false,"existing":null}]}`;

/** Cuts section texts to fit the chapter budget, each in proportion to its length. */
function fit(sections: ChapterInput["sections"]): ChapterInput["sections"] {
  const total = sections.reduce((sum, s) => sum + s.text.length, 0);
  if (total <= CHAPTER_BUDGET) return sections;
  const ratio = CHAPTER_BUDGET / total;
  return sections.map((s) => ({ ...s, text: `${s.text.slice(0, Math.floor(s.text.length * ratio))} …` }));
}

export function extractionPrompt(
  chapter: ChapterInput,
  context: {
    module: string;
    outcomes: string;
    known: string[];
    terms: string[];
    rejected: string[];
    /** Output language; null keeps the language of the material. */
    language?: { code: string; name: string } | null;
  },
): string {
  const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "(none)");
  const sections = fit(chapter.sections)
    .map((s, i) => `### S${i + 1}: ${s.title}\n${s.text.trim()}`)
    .join("\n\n");
  return [
    EXTRACTION_PROMPT,
    outputLanguage(context.language),
    `Course: ${context.module}\nChapter: ${chapter.number} ${chapter.title}`,
    `Learning outcomes of the lecture:\n${context.outcomes.trim() || "(none)"}`,
    `Terms already in this chapter:\n${list(context.terms)}`,
    `Known concepts:\n${list(context.known)}`,
    `Rejected:\n${list(context.rejected)}`,
    `Material:\n\n${sections}`,
  ].join("\n\n");
}

/** Validates a model answer; drops concepts without a name and ones with duplicate names. */
export function parseProposals(text: string): { lang: string | null; concepts: Proposal[] } | null {
  const parsed = proposalSchema.safeParse(parseJsonObject(text));
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const concepts = parsed.data.concepts.filter((c) => {
    const key = c.name.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { lang: parsed.data.lang ?? null, concepts };
}

const key = (s: string) => s.trim().toLowerCase();

/** Runs extraction per module in the background, one module at a time per module id. */
export class ConceptExtractor {
  private readonly status = new Map<string, ExtractionStatus>();

  constructor(private readonly ctx: AiContext) {}

  get(moduleId: string): ExtractionStatus {
    return (
      this.status.get(moduleId) ?? {
        state: "idle",
        chaptersDone: 0,
        chaptersTotal: 0,
        proposed: 0,
        error: null,
      }
    );
  }

  /** Whether a text model is chosen (the background model, else the chat model). */
  purpose(): "agent" | "chat" | null {
    const { models } = this.ctx.settings.get();
    return models.agent ? "agent" : models.chat ? "chat" : null;
  }

  /** Starts extraction for a module (all chapters with material, or one). Returns false if already running. */
  start(moduleId: string, nodeId?: string): boolean {
    if (this.get(moduleId).state === "running") return false;
    const status: ExtractionStatus = {
      state: "running",
      chaptersDone: 0,
      chaptersTotal: 0,
      proposed: 0,
      error: null,
    };
    this.status.set(moduleId, status);
    this.running = this.run(moduleId, nodeId, status).catch((error) => {
      status.state = "failed";
      status.error = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    });
    return true;
  }

  private running: Promise<void> = Promise.resolve();

  /** Resolves when the current run is over (tests). */
  idle() {
    return this.running;
  }

  /** Chapters with linked content sections, in outline order, with their numbers ("2.1"). */
  async chapters(moduleId: string): Promise<ChapterInput[]> {
    const { db } = this.ctx;
    const nodes = await db.moduleOutlineNode.findMany({
      where: { moduleId, ...LIVE },
      orderBy: { position: "asc" },
    });
    const sections = await db.section.findMany({
      where: { role: "content", outlineNodeId: { not: null }, document: { moduleId, ...LIVE } },
      orderBy: [{ documentId: "asc" }, { position: "asc" }],
      select: { id: true, title: true, text: true, outlineNodeId: true, parentId: true },
    });
    const result: ChapterInput[] = [];
    const walk = (parentId: string | null, prefix: string) => {
      nodes
        .filter((n) => n.parentId === parentId)
        .forEach((n, i) => {
          const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
          // Topics have no text of their own; their slides carry it and share the topic's link.
          const own = sections.filter((s) => s.outlineNodeId === n.id && s.text.trim());
          if (own.length > 0) result.push({ nodeId: n.id, number, title: n.title, sections: own });
          walk(n.id, number);
        });
    };
    walk(null, "");
    return result;
  }

  private async run(moduleId: string, nodeId: string | undefined, status: ExtractionStatus) {
    const { db, deviceId } = this.ctx;
    const purpose = this.purpose();
    if (!purpose) throw new Error("No text model chosen");
    const module = await db.module.findFirstOrThrow({ where: { id: moduleId, ...LIVE } });
    const chapters = (await this.chapters(moduleId)).filter((c) => !nodeId || c.nodeId === nodeId);
    status.chaptersTotal = chapters.length;

    const outcomes = (
      await db.section.findMany({
        where: { role: "frame", document: { moduleId, ...LIVE } },
        select: { title: true, text: true },
      })
    )
      .filter((s) => /learning (outcomes|objectives|goals)|lernziele/i.test(s.title))
      .map((s) => s.text)
      .join("\n")
      .slice(0, 4000);

    const language = agentLanguage(this.ctx.settings.get());
    for (const chapter of chapters) {
      const terms = await db.moduleTerm.findMany({ where: { outlineNodeId: chapter.nodeId } });
      const live = terms.filter((t) => !t.deletedAt);
      const rejected = terms.filter((t) => t.deletedAt && t.suggested).map((t) => t.label);
      const known = await db.concept.findMany({
        where: LIVE,
        select: { id: true, name: true, aliases: true },
      });

      const result = await generateFor(this.ctx, purpose, "ingestion", {
        maxOutputTokens: 8000,
        prompt: extractionPrompt(chapter, {
          language,
          module: module.name,
          outcomes,
          known: known.slice(0, 400).map((c) => c.name),
          terms: live.map((t) => t.label),
          rejected,
        }),
      });
      const parsed = parseProposals(result.text);
      if (!parsed) {
        throw new Error(
          result.finishReason === "length"
            ? `The model ran out of output budget on chapter ${chapter.number} before answering.`
            : `The model's answer for chapter ${chapter.number} was not the expected JSON.`,
        );
      }

      const byName = new Map<string, string>();
      for (const c of known) {
        byName.set(key(c.name), c.id);
        for (const alias of Array.isArray(c.aliases) ? c.aliases : []) {
          if (typeof alias === "string") byName.set(key(alias), c.id);
        }
      }
      const rejectedKeys = new Set(rejected.map(key));
      let position = Math.max(0, ...live.map((t) => t.position));
      const initialState = await initialTermState(db, moduleId);

      for (const p of parsed.concepts) {
        if (rejectedKeys.has(key(p.name))) continue;
        const sectionIds = (p.sections ?? [])
          .map((n) => chapter.sections[n - 1]?.id)
          .filter((id): id is string => Boolean(id));
        const term =
          live.find((t) => key(t.label) === key(p.name)) ??
          (p.existing ? live.find((t) => key(t.label) === key(p.existing ?? "")) : undefined);

        let conceptId =
          term?.conceptId ??
          byName.get(key(p.name)) ??
          (p.existing ? byName.get(key(p.existing)) : undefined) ??
          (p.aliases ?? []).map((a) => byName.get(key(a))).find(Boolean);
        if (!conceptId) {
          const concept = await db.concept.create({
            data: {
              name: p.name,
              aliases: (p.aliases ?? []).filter(Boolean),
              shortDefinition: p.definition ?? "",
              lang: parsed.lang ?? language?.code ?? "und",
              deviceId,
            },
          });
          conceptId = concept.id;
          byName.set(key(p.name), conceptId);
        }

        const existingContext = await db.conceptContext.findUnique({
          where: { conceptId_moduleId: { conceptId, moduleId } },
        });
        const sources = [
          ...new Set([
            ...(Array.isArray(existingContext?.sourceSectionIds)
              ? (existingContext.sourceSectionIds as string[])
              : []),
            ...sectionIds,
          ]),
        ];
        await db.conceptContext.upsert({
          where: { conceptId_moduleId: { conceptId, moduleId } },
          create: {
            conceptId,
            moduleId,
            definitionInContext: p.inContext ?? p.definition ?? "",
            notation: p.notation ?? null,
            sourceSectionIds: sources,
            deviceId,
          },
          update: {
            sourceSectionIds: sources,
            deletedAt: null,
            ...(!existingContext?.definitionInContext && {
              definitionInContext: p.inContext ?? p.definition ?? "",
            }),
            deviceId,
          },
        });
        for (const sectionId of sectionIds) {
          await db.sectionMention.upsert({
            where: { sectionId_conceptId: { sectionId, conceptId } },
            create: { sectionId, conceptId },
            update: {},
          });
        }

        if (term) {
          // Known term: link it to the concept, keep the learner's label and goal.
          await db.moduleTerm.update({
            where: { id: term.id },
            data: { conceptId, examHint: term.examHint || Boolean(p.examRelevant), deviceId },
          });
        } else {
          const created = await db.moduleTerm.create({
            data: {
              outlineNodeId: chapter.nodeId,
              label: p.name,
              conceptId,
              goal: null,
              suggested: true,
              examHint: Boolean(p.examRelevant),
              state: initialState,
              position: ++position,
              deviceId,
            },
          });
          live.push(created);
          status.proposed++;
        }
      }
      status.chaptersDone++;
    }
    // Terms the learner had already chosen to learn may have just gained their concept.
    await syncDefinitionCards(this.ctx, moduleId);
    status.state = "done";
  }
}
