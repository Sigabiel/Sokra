import type { ModelPurpose, ModelSpec, ModelTestResult } from "@sokra/shared";
import { type CallSettings, generateText, type LanguageModel, type ModelMessage } from "ai";
import type { DataContext } from "../db.ts";
import type { UsagePurpose } from "../generated/prisma/enums.ts";
import type { SemanticIndex } from "../semantic/index.ts";
import type { SettingsStore } from "../settings/store.ts";
import type { WebTools } from "../web/tools.ts";
import type { PriceCatalog } from "./catalog.ts";
import { fakeMode, withFakes } from "./fake.ts";
import { createLiveToken, type LiveTokenFactory } from "./live.ts";
import { languageModel, ProviderError } from "./providers.ts";
import { recordUsage } from "./usage.ts";

/** Everything that calls models: data, settings, and how a spec becomes a model (swapped in tests). */
export interface AiContext extends DataContext {
  settings: SettingsStore;
  prices: PriceCatalog;
  model: (spec: ModelSpec) => LanguageModel;
  /** Short-lived tokens for realtime voice in the browser (swapped in tests). */
  liveToken: LiveTokenFactory;
  /** Local embeddings; absent in tests that do not need them. */
  semantic?: SemanticIndex;
  /** Web requests (search, page reader, saving pages); swapped in tests. */
  fetch?: typeof fetch;
  /** Web search and page reading for research; swapped in tests and the dev fake mode. */
  web?: WebTools;
  /** Used when no model is chosen for a purpose (only the dev fake mode sets it). */
  fallbackModel?: ModelSpec;
  /** Set for work inside a session, so its cost can be shown there. */
  sessionId?: string;
}

export function aiContext(data: DataContext, settings: SettingsStore, prices: PriceCatalog): AiContext {
  const ctx: AiContext = {
    ...data,
    settings,
    prices,
    model: (spec) => languageModel(settings, spec),
    liveToken: createLiveToken,
  };
  // Development only: scripted model and web (see docs/architecture.md, "Fake mode").
  return fakeMode() ? withFakes(ctx) : ctx;
}

export function chosenModel(ctx: AiContext, purpose: ModelPurpose): ModelSpec {
  const spec = ctx.settings.get().models[purpose] ?? ctx.fallbackModel;
  if (!spec) throw new ProviderError("not_configured", `No model chosen for ${purpose}`);
  return spec;
}

/** Claude models whose thinking cannot be turned off: they reject a request that tries to (HTTP 400). */
const ALWAYS_THINKS = /^anthropic:claude-(opus-5-[56]|sonnet-5-6|fable-|mythos-)/;
const THINKING_ROOM = 4000;

/**
 * Settings for a call that should not think, for every model call of ours that wants that. Models that
 * always think get the lowest effort instead, and room for it on top of the answer's limit.
 */
export function withoutThinking(
  spec: ModelSpec,
  maxOutputTokens?: number,
): Pick<CallSettings, "reasoning" | "maxOutputTokens"> {
  const thinks = ALWAYS_THINKS.test(spec);
  return {
    reasoning: thinks ? "low" : "none",
    ...(maxOutputTokens && { maxOutputTokens: maxOutputTokens + (thinks ? THINKING_ROOM : 0) }),
  };
}

/**
 * A generation with the model chosen for `purpose`, logged to the usage log. `maxOutputTokens` caps
 * text and reasoning together, so `reasoning` is set to `"none"` by default: a thinking model that
 * is free to think spends the whole budget on reasoning and returns no text at all.
 * Claude models that always think are the exception (`withoutThinking`).
 */
export async function generateFor(
  ctx: AiContext,
  purpose: Exclude<ModelPurpose, "voice">,
  logAs: UsagePurpose,
  request: {
    system?: string;
    maxOutputTokens?: number;
    reasoning?: CallSettings["reasoning"];
    abortSignal?: AbortSignal;
  } & ({ prompt: string } | { messages: ModelMessage[] }),
) {
  const spec = chosenModel(ctx, purpose);
  const started = performance.now();
  const result = await generateText({
    model: ctx.model(spec),
    ...request,
    ...((request.reasoning ?? "none") === "none" && withoutThinking(spec, request.maxOutputTokens)),
  });
  const inputTokens = result.usage.inputTokens ?? 0;
  const outputTokens = result.usage.outputTokens ?? 0;
  const costUsd = await recordUsage(ctx, ctx.settings, ctx.prices, {
    spec,
    purpose: logAs,
    inputTokens,
    outputTokens,
    audioSeconds: 0,
  });
  return {
    spec,
    text: result.text,
    finishReason: result.finishReason,
    ms: Math.round(performance.now() - started),
    inputTokens,
    outputTokens,
    costUsd,
  };
}

/** The test button in Settings: a tiny real call, logged like any other, so it shows up in costs. */
export async function testModel(
  ctx: AiContext,
  purpose: "chat" | "agent" | "vision",
): Promise<ModelTestResult> {
  return generateFor(ctx, purpose, purpose === "vision" ? "ingestion" : purpose, {
    prompt: "Reply with the single word OK.",
    maxOutputTokens: 16,
  });
}
