import type { PushMessage } from "@sokra/shared";
import { IntlMessageFormat } from "intl-messageformat";
// The notification texts live in the web app's catalogs like every other string, so translations and
// the key check cover them too. The server formats them because the service worker has no catalogs.
import de from "../../../web/src/i18n/locales/de.json" with { type: "json" };
import en from "../../../web/src/i18n/locales/en.json" with { type: "json" };

const CATALOGS: Record<string, Record<string, string>> = { en, de };

type PushKey = Extract<keyof typeof en, `push.${string}`>;

/** Formats a `push.*` message in the app language (falls back to English). */
export function pushText(locale: string, key: PushKey, values?: Record<string, string | number>): string {
  const lang = locale in CATALOGS ? locale : "en";
  const source = CATALOGS[lang]?.[key] ?? en[key];
  return String(new IntlMessageFormat(source, lang).format(values));
}

/** The daily review reminder: how many cards are due today. */
export function reviewReminder(locale: string, due: number): PushMessage {
  return {
    title: pushText(locale, "push.review.title"),
    body: pushText(locale, "push.review.body", { count: due }),
    url: "/flashcards/review",
    tag: "sokra-reminder",
  };
}

/** A running streak that today's reviews have not kept yet. */
export function streakReminder(locale: string, days: number, left: number): PushMessage {
  return {
    title: pushText(locale, "push.streak.title", { days }),
    body: pushText(locale, "push.streak.body", { left }),
    url: "/flashcards/review",
    tag: "sokra-reminder",
  };
}

/** Sent from Settings to check that notifications reach this device. */
export function testMessage(locale: string): PushMessage {
  return {
    title: pushText(locale, "push.test.title"),
    body: pushText(locale, "push.test.body"),
    url: "/settings#app",
    tag: "sokra-test",
  };
}
