/**
 * The research brief: what the interview found out, merged from the interview agent's updates and
 * the learner's own edits, plus the estimate of chapters, duration and cost shown next to it.
 */
import {
  RESEARCH_DEPTHS,
  type ResearchBrief,
  type ResearchDepth,
  type ResearchEstimate,
} from "@sokra/shared";
import { z } from "zod";
import { estimateCost } from "../ai/prices.ts";
import { isLocalProvider, ProviderError, parseSpec } from "../ai/providers.ts";
import { type AiContext, chosenModel } from "../ai/run.ts";

export const EMPTY_BRIEF: ResearchBrief = {
  topic: "",
  goal: null,
  known: [],
  depth: null,
  inScope: [],
  later: [],
  timePerWeek: null,
  chapters: null,
  budgetUsd: null,
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .transform((s) => s.slice(0, max));
const list = z.array(text(160)).transform((items) => [...new Set(items.filter(Boolean))].slice(0, 40));

/** A change to the brief, from the interview agent's tool or the learner's edit. Lists replace. */
export const briefPatch = z.object({
  topic: text(120).optional(),
  goal: text(600).nullable().optional(),
  known: list.optional(),
  depth: z.enum(RESEARCH_DEPTHS).nullable().optional(),
  inScope: list.optional(),
  later: list.optional(),
  timePerWeek: text(120).nullable().optional(),
  chapters: z
    .object({ min: z.number().int().min(1).max(40), max: z.number().int().min(1).max(40) })
    .transform((c) => ({ min: Math.min(c.min, c.max), max: Math.max(c.min, c.max) }))
    .nullable()
    .optional(),
  budgetUsd: z.number().min(0.1).max(500).nullable().optional(),
});
export type BriefPatch = z.infer<typeof briefPatch>;

/** The stored brief, tolerant of older or partial JSON. */
export function readBrief(json: unknown): ResearchBrief {
  const parsed = briefPatch.safeParse(json);
  return { ...EMPTY_BRIEF, ...(parsed.success ? stripUndefined(parsed.data) : {}) } as ResearchBrief;
}

export function mergeBrief(brief: ResearchBrief, patch: BriefPatch): ResearchBrief {
  return { ...brief, ...stripUndefined(patch) } as ResearchBrief;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Enough to research: a topic, a goal, a depth and what the module covers. */
export function briefComplete(b: ResearchBrief): boolean {
  return Boolean(b.topic.trim() && b.goal?.trim() && b.depth && b.inScope.length > 0);
}

/** Chapters when the interview gave no estimate: one per topic in scope, bounded by the depth. */
const DEFAULT_CHAPTERS: Record<ResearchDepth, { min: number; max: number }> = {
  overview: { min: 4, max: 6 },
  working: { min: 6, max: 8 },
  formal: { min: 7, max: 10 },
};

/** Rough tokens per chapter: one researcher, one writer, a share of plan, outline and the check. */
const TOKENS_PER_CHAPTER = { input: 160_000, output: 14_000 };
/** Minutes per chapter with four researchers at once. */
const MINUTES_PER_CHAPTER = { min: 5, max: 8 };
/** Budget when nothing is known about prices. */
export const DEFAULT_BUDGET_USD = 3;

export function researchModel(ctx: AiContext) {
  try {
    return chosenModel(ctx, "agent");
  } catch (error) {
    if (error instanceof ProviderError) return chosenModel(ctx, "chat");
    throw error;
  }
}

/** Chapters the module will likely have: the interview's estimate, else from depth and scope. */
export function estimatedChapters(b: ResearchBrief): { min: number; max: number } | null {
  return (
    b.chapters ??
    (b.depth
      ? b.inScope.length
        ? {
            min: Math.max(DEFAULT_CHAPTERS[b.depth].min - 2, Math.min(b.inScope.length, 12)),
            max: Math.max(DEFAULT_CHAPTERS[b.depth].min, Math.min(b.inScope.length + 2, 14)),
          }
        : DEFAULT_CHAPTERS[b.depth]
      : null)
  );
}

export function estimate(ctx: AiContext, b: ResearchBrief): ResearchEstimate {
  const chapters = estimatedChapters(b);
  let model: string | null = null;
  try {
    model = researchModel(ctx);
  } catch {
    model = null;
  }
  let costUsd: number | null = null;
  if (chapters && model) {
    const mid = (chapters.min + chapters.max) / 2;
    const depthFactor = b.depth === "formal" ? 1.3 : b.depth === "overview" ? 0.7 : 1;
    const { provider } = parseSpec(model);
    costUsd = estimateCost(
      model,
      {
        inputTokens: Math.round(mid * TOKENS_PER_CHAPTER.input * depthFactor),
        outputTokens: Math.round(mid * TOKENS_PER_CHAPTER.output * depthFactor),
        audioSeconds: 0,
      },
      isLocalProvider(ctx.settings, provider),
      ctx.prices,
    );
  }
  return {
    chapters,
    minutes: chapters
      ? { min: chapters.min * MINUTES_PER_CHAPTER.min, max: chapters.max * MINUTES_PER_CHAPTER.max }
      : null,
    costUsd,
    model,
  };
}

/** The run's spending limit: the learner's, else twice the estimate, at least the default. */
export function budgetFor(ctx: AiContext, b: ResearchBrief): number {
  if (b.budgetUsd) return b.budgetUsd;
  const cost = estimate(ctx, b).costUsd;
  return cost === null ? DEFAULT_BUDGET_USD : Math.max(DEFAULT_BUDGET_USD, Math.ceil(cost * 2));
}
