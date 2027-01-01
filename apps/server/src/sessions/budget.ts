/** How much the tutor should carry, and how characters convert to tokens without a tokenizer. */
import type { Tool } from "ai";
import type { AiContext } from "../ai/run.ts";
import { agentLanguage } from "../settings/store.ts";
import {
  createTutorTools,
  type TurnUsage,
  toolChars,
  type tutorContext,
  tutorSystemPrompt,
} from "./tutor.ts";

/**
 * The working budget in tokens. Models get less reliable long before their window is full, so this is
 * far below what most of them accept; small models get a share of their window instead.
 */
const BUDGET = 50_000;
const WINDOW_SHARE = 0.6;
/** Before the first measured answer: typical for prose with formulas in European languages. */
const DEFAULT_RATIO = 1 / 3.5;

export function budgetFor(ctx: AiContext) {
  const model = ctx.settings.get().models.chat ?? ctx.fallbackModel ?? null;
  const modelLimit = model ? ctx.prices.contextLimit(model) : null;
  const budget = modelLimit ? Math.min(BUDGET, Math.round(modelLimit * WINDOW_SHARE)) : BUDGET;
  return { model, modelLimit, budget };
}

export const usageOf = (m: { parts: unknown }) => (m.parts as { usage?: TurnUsage } | null)?.usage ?? null;

/** Tokens per character as measured on the last answer, within reason (some servers report odd counts). */
export function tokensPerChar(messages: { parts: unknown }[]): number {
  const measured = messages.findLast((m) => usageOf(m)?.ratio)?.parts as { usage: TurnUsage } | undefined;
  const ratio = measured?.usage.ratio;
  return ratio ? Math.min(0.6, Math.max(0.2, ratio)) : DEFAULT_RATIO;
}

/** Instructions, outline and tools, without the summary of a compacted part. */
export function rulesTokens(
  ctx: AiContext,
  context: Awaited<ReturnType<typeof tutorContext>>,
  ratio: number,
): number {
  const system = tutorSystemPrompt({ ...context, earlier: null }, agentLanguage(ctx.settings.get()));
  const { tools } = createTutorTools(ctx, { context, current: null, recent: [] }, () => {});
  return (system.length + toolChars(tools as Record<string, Tool>)) * ratio;
}
