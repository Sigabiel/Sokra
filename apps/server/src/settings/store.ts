import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Budget,
  DEFAULT_STREAK_SETTINGS,
  DEFAULT_WEB_SETTINGS,
  type LanguageSettings,
  type ModelChoices,
  type ProviderId,
  type StreakSettings,
  type WebSettings,
} from "@sokra/shared";

/**
 * Device settings and API keys, kept as two files in the data folder.
 *
 * - settings.json: model choices, provider base URLs, budget, languages. Per device, not synced.
 * - secrets.json:  API keys, readable only by the user (mode 600). Only this server reads it;
 *                  keys are never sent to the browser. With a Tauri shell this moves to the OS keychain.
 */
export interface DeviceSettings {
  models: ModelChoices;
  providers: Partial<Record<ProviderId, { baseURL?: string }>>;
  budget: Budget;
  language: LanguageSettings;
  /** Local embeddings for semantic search; off until the learner downloads the model. */
  semantic: { enabled: boolean };
  /** Daily reminder notifications; which devices get them is in push.json. */
  reminders: { time: string };
  streak: StreakSettings;
  /** Sites always allowed or blocked as sources. */
  web: WebSettings;
}

type Secrets = Partial<Record<ProviderId, string>>;

const DEFAULT_SETTINGS: DeviceSettings = {
  models: { chat: null, agent: null, voice: null, vision: null },
  providers: {},
  budget: { monthlyLimitUsd: null, warnAtPercent: 80 },
  language: { app: "en", agent: "app" },
  semantic: { enabled: false },
  reminders: { time: "18:00" },
  streak: DEFAULT_STREAK_SETTINGS,
  web: DEFAULT_WEB_SETTINGS,
};

/**
 * The language models should write in, as an English name for prompts ("German"), or null to
 * follow the material.
 */
export function agentLanguage(settings: DeviceSettings): { code: string; name: string } | null {
  const { app, agent } = settings.language;
  if (agent === "material") return null;
  const code = agent === "app" ? app : agent;
  try {
    return { code, name: new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code };
  } catch {
    return null;
  }
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, "utf8")) as T;
}

/** Write to a temp file and rename, so a crash never leaves half a file behind. */
function writeJson(file: string, value: unknown, mode?: number) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode });
  renameSync(tmp, file);
  if (mode !== undefined) chmodSync(file, mode);
}

export class SettingsStore {
  private readonly settingsFile: string;
  private readonly secretsFile: string;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.settingsFile = join(dataDir, "settings.json");
    this.secretsFile = join(dataDir, "secrets.json");
  }

  get(): DeviceSettings {
    const stored = readJson<Partial<DeviceSettings>>(this.settingsFile, {});
    return {
      models: { ...DEFAULT_SETTINGS.models, ...stored.models },
      providers: { ...stored.providers },
      budget: { ...DEFAULT_SETTINGS.budget, ...stored.budget },
      language: { ...DEFAULT_SETTINGS.language, ...stored.language },
      semantic: { ...DEFAULT_SETTINGS.semantic, ...stored.semantic },
      reminders: { ...DEFAULT_SETTINGS.reminders, ...stored.reminders },
      streak: { ...DEFAULT_SETTINGS.streak, ...stored.streak },
      web: { ...DEFAULT_SETTINGS.web, ...stored.web },
    };
  }

  update(change: (settings: DeviceSettings) => void): DeviceSettings {
    const settings = this.get();
    change(settings);
    writeJson(this.settingsFile, settings);
    return settings;
  }

  getKey(provider: ProviderId): string | undefined {
    return readJson<Secrets>(this.secretsFile, {})[provider] || undefined;
  }

  setKey(provider: ProviderId, apiKey: string | null) {
    const secrets = readJson<Secrets>(this.secretsFile, {});
    if (apiKey) secrets[provider] = apiKey;
    else delete secrets[provider];
    writeJson(this.secretsFile, secrets, 0o600);
  }
}
