import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  type ModelOption,
  type ModelSpec,
  PROVIDER_IDS,
  type ProviderId,
  type ProviderStatus,
} from "@sokra/shared";
import type { LanguageModel } from "ai";
import type { SettingsStore } from "../settings/store.ts";

/**
 * The providers Sokra can talk to. Text and vision go through the AI SDK (see docs/architecture.md,
 * "Providers and models"); realtime voice has its own adapter and only uses the Google key from here.
 */
interface ProviderInfo {
  /** "required": cloud API key; "optional": local servers ignore it, cloud endpoints need it. */
  key: "required" | "optional";
  defaultBaseURL?: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  google: { key: "required" },
  anthropic: { key: "required" },
  openai: { key: "required" },
  ollama: { key: "optional", defaultBaseURL: "http://localhost:11434/v1" },
  // Ollama's hosted models: OpenAI-compatible API with an ollama.com key. Prices come from models.dev.
  "ollama-cloud": { key: "required", defaultBaseURL: "https://ollama.com/v1" },
  "openai-compatible": { key: "optional" },
};

export class ProviderError extends Error {
  constructor(
    readonly code: "not_configured" | "bad_spec" | "list_failed",
    message: string,
  ) {
    super(message);
  }
}

const isLocalUrl = (url: string | null | undefined) =>
  !!url && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

export function parseSpec(spec: string): { provider: ProviderId; model: string } {
  const colon = spec.indexOf(":");
  const provider = spec.slice(0, colon);
  const model = spec.slice(colon + 1);
  if (colon < 0 || !isProviderId(provider) || !model) {
    throw new ProviderError("bad_spec", `Expected "<provider>:<model>", got "${spec}"`);
  }
  return { provider, model };
}

function baseURLOf(store: SettingsStore, id: ProviderId): string | null {
  return store.get().providers[id]?.baseURL ?? PROVIDERS[id].defaultBaseURL ?? null;
}

export function providerStatus(store: SettingsStore, id: ProviderId): ProviderStatus {
  const key = store.getKey(id);
  const baseURL = baseURLOf(store, id);
  const local = isLocalUrl(baseURL);
  // A local server counts as set up only once its address was saved, so Sokra doesn't list Ollama as
  // connected (and query it) on computers that don't run it.
  const saved = !!store.get().providers[id]?.baseURL;
  const ready = PROVIDERS[id].key === "required" ? !!key : saved && (local || !!key);
  return { id, ready, keyHint: key ? key.slice(-4) : null, baseURL, local };
}

/** Prices are zero for models that run on this computer. */
export function isLocalProvider(store: SettingsStore, id: ProviderId): boolean {
  return providerStatus(store, id).local;
}

export function requireReady(store: SettingsStore, id: ProviderId) {
  const status = providerStatus(store, id);
  if (!status.ready) throw new ProviderError("not_configured", `Provider ${id} is not set up`);
  return { key: store.getKey(id), baseURL: status.baseURL };
}

/** Builds an AI SDK model for a `<provider>:<model>` spec with the stored key. */
export function languageModel(store: SettingsStore, spec: ModelSpec): LanguageModel {
  const { provider, model } = parseSpec(spec);
  const { key, baseURL } = requireReady(store, provider);
  switch (provider) {
    case "google":
      return createGoogleGenerativeAI({ apiKey: key })(model);
    case "anthropic":
      return createAnthropic({ apiKey: key })(model);
    case "openai":
      return createOpenAI({ apiKey: key })(model);
    case "ollama":
    case "ollama-cloud":
    case "openai-compatible":
      return createOpenAICompatible({ name: provider, baseURL: baseURL ?? "", apiKey: key ?? "none" })(model);
  }
}

async function getJson(url: string, headers: Record<string, string>) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new ProviderError("list_failed", `${new URL(url).host} answered HTTP ${res.status}`);
  return (await res.json()) as unknown;
}

/**
 * Models the provider offers to this key. Uses each provider's model list endpoint, which costs
 * nothing, so it also checks that a key works. `live` lists only realtime (voice) models.
 */
export async function listModels(
  store: SettingsStore,
  id: ProviderId,
  kind: "text" | "live",
): Promise<ModelOption[]> {
  const { key, baseURL } = requireReady(store, id);
  const option = (model: string, label = model): ModelOption => ({ spec: `${id}:${model}`, label });

  if (id === "google") {
    const body = (await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
      "x-goog-api-key": key ?? "",
    })) as { models?: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] };
    const method = kind === "live" ? "bidiGenerateContent" : "generateContent";
    return (body.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes(method))
      .map((m) => option(m.name.replace(/^models\//, ""), m.displayName));
  }
  if (kind === "live") return []; // Realtime voice is Gemini Live only for now.

  if (id === "anthropic") {
    const body = (await getJson("https://api.anthropic.com/v1/models?limit=1000", {
      "x-api-key": key ?? "",
      "anthropic-version": "2023-06-01",
    })) as { data?: { id: string; display_name?: string }[] };
    return (body.data ?? []).map((m) => option(m.id, m.display_name));
  }

  const url = id === "openai" ? "https://api.openai.com/v1" : (baseURL ?? "");
  const body = (await getJson(
    `${url.replace(/\/$/, "")}/models`,
    key ? { Authorization: `Bearer ${key}` } : {},
  )) as {
    data?: { id: string }[];
  };
  return (body.data ?? []).map((m) => option(m.id)).sort((a, b) => a.label.localeCompare(b.label));
}
