import de from "./locales/de.json";
import en from "./locales/en.json";

/** English is the source locale; every other catalog must have exactly its keys. */
export const SOURCE_LOCALE = "en";
export const SUPPORTED_LOCALES = ["en", "de"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export type MessageKey = keyof typeof en;
export const catalogs: Record<Locale, Record<MessageKey, string>> = { en, de };

/** Each language named in itself. Endonyms are the same in every locale, so they are not in the catalogs. */
export const LANGUAGE_NAMES: Record<Locale, string> = { en: "English", de: "Deutsch" };

/** The user's choice in Settings: follow the system, or a fixed locale. */
export type LocalePreference = "system" | Locale;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/** First supported locale among the browser's preferred languages (`de-AT` matches `de`), else English. */
export function detectSystemLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return SOURCE_LOCALE;
}

export function resolveLocale(preference: LocalePreference, languages: readonly string[]): Locale {
  return preference === "system" ? detectSystemLocale(languages) : preference;
}
