import { en, type MessageKey } from "./en.ts";
import { de } from "./de.ts";

const catalogs: Record<string, Record<MessageKey, string>> = { en, de };

/** Locale: ?lang=de overrides, otherwise the browser language, falling back to en. */
export const locale: string = (() => {
  const q = new URLSearchParams(location.search).get("lang");
  const nav = navigator.language.slice(0, 2);
  return [q, nav].find((l): l is string => !!l && l in catalogs) ?? "en";
})();

export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const msg = catalogs[locale][key] ?? en[key];
  return msg.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`));
}

/** Fills every element with data-i18n="key" (text) or data-i18n-placeholder="key". */
export function applyI18n(root: ParentNode = document) {
  document.documentElement.lang = locale;
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n as MessageKey)));
  root.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]").forEach(
    (el) => (el.placeholder = t(el.dataset.i18nPlaceholder as MessageKey)),
  );
}
