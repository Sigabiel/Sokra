import type {
  Budget,
  LanguageSettings,
  ModelChoices,
  ModelOption,
  ProviderStatus,
  StreakSettings,
  UsageRange,
  UsageSummary,
  WebStatus,
} from "@sokra/shared";
import { DAILY_GOAL, dayKey, daysFromNow } from "./store.ts";

/** Sample settings. Keys are made up; no provider is ever called. */
export const settings = {
  language: { app: "en", agent: "app" } as LanguageSettings,
  budget: { monthlyLimitUsd: 15, warnAtPercent: 80 } as Budget,
  streak: { dailyGoal: DAILY_GOAL, show: true, animations: true } as StreakSettings,
  web: {
    allow: ["docs.example.org"],
    block: ["ads.example.net"],
    search: "ollama",
    reader: "ollama",
  } as WebStatus,
  models: {
    chat: "anthropic:claude-sonnet-5-5",
    agent: "anthropic:claude-haiku-5-5",
    voice: "google:gemini-4-live",
    vision: "anthropic:claude-haiku-5-5",
  } as ModelChoices,
};

const provider = (id: ProviderStatus["id"], keyHint: string | null): ProviderStatus => ({
  id,
  ready: keyHint !== null,
  keyHint,
  baseURL: null,
  local: false,
});

export const PROVIDERS: ProviderStatus[] = [
  provider("google", "demo"),
  provider("anthropic", "demo"),
  provider("openai", null),
  provider("ollama-cloud", "demo"),
  provider("ollama", null),
  provider("openai-compatible", null),
];

/** What the model menus offer. Without prices, which would go out of date here. */
export function modelOptions(id: string, kind: string | null): ModelOption[] {
  if (id === "anthropic" && kind !== "live")
    return [
      { spec: "anthropic:claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { spec: "anthropic:claude-haiku-5-5", label: "Claude Haiku 5.5" },
    ];
  if (id === "google")
    return kind === "live"
      ? [{ spec: "google:gemini-4-live", label: "Gemini 4 Live" }]
      : [{ spec: "google:gemini-3.8-flash", label: "Gemini 3.8 Flash" }];
  if (id === "ollama-cloud" && kind !== "live")
    return [{ spec: "ollama-cloud:gpt-oss:120b", label: "gpt-oss 120B" }];
  return [];
}

export function usage(range: UsageRange): UsageSummary {
  const days = range === "week" ? 7 : range === "month" ? new Date().getDate() : 30;
  const perDay = Array.from({ length: days }, (_, i) => {
    const date = daysFromNow(i - days + 1);
    const n = date.getDate();
    return {
      date: dayKey(date),
      voice: n % 4 === 1 ? 0.12 + (n % 3) * 0.05 : 0,
      text: n % 3 === 0 ? 0 : 0.03 + (n % 5) * 0.018,
      ingestion: n % 9 === 4 ? 0.21 : 0,
    };
  });
  const sum = (key: "voice" | "text" | "ingestion") => perDay.reduce((total, d) => total + d[key], 0);
  const [voice, text, ingestion] = [sum("voice"), sum("text"), sum("ingestion")];
  const totalUsd = voice + text + ingestion;
  const tokens = (usd: number, share: number) => Math.round(usd * 140_000 * share);
  const group = (costUsd: number, audioSeconds = 0) => ({
    costUsd,
    inputTokens: tokens(costUsd, 1),
    outputTokens: tokens(costUsd, 0.2),
    audioSeconds,
  });
  return {
    range,
    from: perDay[0]?.date ?? dayKey(new Date()),
    pricesChecked: dayKey(new Date()),
    totalUsd,
    monthUsd: range === "month" ? totalUsd : usage("month").totalUsd,
    groups: {
      voice: group(voice, Math.round(voice * 4200)),
      text: group(text),
      ingestion: group(ingestion),
    },
    perDay,
    byModel: [
      {
        provider: "google",
        model: "gemini-4-live",
        purposes: ["voice"],
        ...group(voice, Math.round(voice * 4200)),
      },
      { provider: "anthropic", model: "claude-sonnet-5-5", purposes: ["chat"], ...group(text) },
      {
        provider: "anthropic",
        model: "claude-haiku-5-5",
        purposes: ["ingestion", "cards"],
        ...group(ingestion),
      },
    ],
  };
}
