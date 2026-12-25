/** Settings and usage shapes shared by server and web. */

export const PROVIDER_IDS = [
  "google",
  "anthropic",
  "openai",
  "ollama-cloud",
  "ollama",
  "openai-compatible",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** What a model is chosen for in Settings. Embeddings run locally and come later. */
export const MODEL_PURPOSES = ["chat", "agent", "voice", "vision"] as const;
export type ModelPurpose = (typeof MODEL_PURPOSES)[number];

/** `<provider>:<model id>`, e.g. `anthropic:claude-sonnet-5-5`. */
export type ModelSpec = `${ProviderId}:${string}`;

export interface ProviderStatus {
  id: ProviderId;
  /** True when the provider can be used: a key is stored, or it needs none (local Ollama). */
  ready: boolean;
  /** Last four characters of the stored key, so you can tell keys apart. Never the key itself. */
  keyHint: string | null;
  baseURL: string | null;
  /** Runs on this computer (Ollama or an OpenAI-compatible server on localhost). */
  local: boolean;
}

export interface ProviderUpdate {
  /** New key; null removes it; omitted keeps it. */
  apiKey?: string | null;
  baseURL?: string | null;
}

/** List price in US dollars per million tokens. */
export interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
  cacheReadPerMTok?: number;
}

export interface ModelOption {
  spec: ModelSpec;
  label: string;
  /** From the models.dev catalog or the built-in table; null when unknown or free (local). */
  price?: ModelPrice | null;
}

export type ModelChoices = Record<ModelPurpose, ModelSpec | null>;

export interface ModelTestResult {
  spec: ModelSpec;
  text: string;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
}

export interface Budget {
  /** Monthly spending limit in US dollars; null for none. */
  monthlyLimitUsd: number | null;
  /** Share of the limit (0–100) at which Settings shows a warning. */
  warnAtPercent: number;
}

export type UsageRange = "week" | "month" | "all";
/** How costs are grouped in Settings, as in the architecture: voice, text, ingestion. */
export type UsageGroup = "voice" | "text" | "ingestion";

export interface UsageSummary {
  range: UsageRange;
  /** First day of the range (YYYY-MM-DD, local time of the server). */
  from: string;
  /** Date the prices were last checked: last models.dev fetch, else the built-in table (YYYY-MM-DD). */
  pricesChecked: string;
  totalUsd: number;
  /** Spending in the current calendar month, for the limit. */
  monthUsd: number;
  groups: Record<
    UsageGroup,
    { costUsd: number; inputTokens: number; outputTokens: number; audioSeconds: number }
  >;
  perDay: { date: string; voice: number; text: number; ingestion: number }[];
  byModel: {
    provider: string;
    model: string;
    purposes: string[];
    inputTokens: number;
    outputTokens: number;
    audioSeconds: number;
    /** Null when no price is known for the model. */
    costUsd: number | null;
  }[];
}

/**
 * Language settings. `app` mirrors the interface language (the web app reports it);
 * `agent` is the language models write in: like the app, like the material, or a fixed locale code.
 */
export interface LanguageSettings {
  app: string;
  agent: "app" | "material" | (string & {});
}

/** Daily streak preferences. */
export interface StreakSettings {
  /** Reviews per day that keep the streak. When fewer cards are due, reviewing all of them counts. */
  dailyGoal: number;
  /** Flame in the sidebar and the streak card in the hub. */
  show: boolean;
  /** Flame, counter, freeze and milestone animations. Off anyway when the system asks for less motion. */
  animations: boolean;
}

export const DEFAULT_STREAK_SETTINGS: StreakSettings = { dailyGoal: 20, show: true, animations: true };

/** Web research: where pages are searched and read, and which sites are always allowed or blocked. */
export interface WebSettings {
  /** Domains always treated as primary sources (e.g. "docs.mycompany.com"). */
  allow: string[];
  /** Domains never used as sources. */
  block: string[];
}

export const DEFAULT_WEB_SETTINGS: WebSettings = { allow: [], block: [] };

export interface WebStatus extends WebSettings {
  /** The search backend in use, or null when none is set up (search needs an Ollama Cloud key). */
  search: "ollama" | null;
  /** How pages are read: through Ollama's reader with a key, else fetched directly by the server. */
  reader: "ollama" | "direct";
}
