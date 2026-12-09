/**
 * List prices in US dollars, used to estimate what each call cost. Prices change: the date says when
 * a row was checked. Models without a row are logged with an unknown cost; local models cost nothing.
 *
 * Text models: per million input / output tokens. Realtime voice: per minute of conversation.
 */
export const PRICES_CHECKED = "2026-12-09";

interface TokenPrice {
  inputPerMTok: number;
  outputPerMTok: number;
}
interface MinutePrice {
  perMinute: number;
}

const PRICES: Record<string, TokenPrice | MinutePrice> = {
  // Anthropic, first-party API.
  "anthropic:claude-opus-5-5": { inputPerMTok: 4, outputPerMTok: 20 },
  "anthropic:claude-sonnet-5-5": { inputPerMTok: 2, outputPerMTok: 10 },
  "anthropic:claude-sonnet-5": { inputPerMTok: 2, outputPerMTok: 10 },
  // Haiku 5.5: prompts up to 100K tokens (longer prompts cost $0.50 / $2.50).
  "anthropic:claude-haiku-5-5": { inputPerMTok: 0.1, outputPerMTok: 0.5 },
  "anthropic:claude-haiku-4-5": { inputPerMTok: 1, outputPerMTok: 5 },
  // Google Gemini API, standard tier.
  "google:gemini-3.8-flash": { inputPerMTok: 0.75, outputPerMTok: 3.75 },
  "google:gemini-3.5-flash-lite": { inputPerMTok: 0.3, outputPerMTok: 2.5 },
  "google:gemini-3.1-flash-lite": { inputPerMTok: 0.25, outputPerMTok: 1.5 },
  "google:gemini-4-hydrogen": { inputPerMTok: 1.5, outputPerMTok: 7.5 },
  // Gemini Live: rough per-minute estimate for a spoken conversation (see docs/architecture.md).
  "google:gemini-4-live": { perMinute: 0.013 },
  "google:gemini-3.8-live": { perMinute: 0.013 },
};

export interface UsageAmounts {
  inputTokens: number;
  outputTokens: number;
  audioSeconds: number;
}

/** Estimated cost in US dollars, or null when the model has no known price. */
export function estimateCost(spec: string, usage: UsageAmounts, local: boolean): number | null {
  if (local) return 0;
  const price = PRICES[spec];
  if (!price) return null;
  if ("perMinute" in price) return (usage.audioSeconds / 60) * price.perMinute;
  return (usage.inputTokens * price.inputPerMTok + usage.outputTokens * price.outputPerMTok) / 1_000_000;
}
