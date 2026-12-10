import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { IntlProvider, useIntl } from "react-intl";
import { api } from "@/lib/api.ts";
import {
  catalogs,
  detectSystemLocale,
  isLocale,
  type Locale,
  type LocalePreference,
  type MessageKey,
  resolveLocale,
  SOURCE_LOCALE,
} from "./locales.ts";

/** The locale choice is stored per device, not synced (see docs/architecture.md, i18n). */
const STORAGE_KEY = "sokra.locale";

function readPreference(): LocalePreference {
  const stored = localStorage.getItem(STORAGE_KEY);
  return isLocale(stored) ? stored : "system";
}

interface LocaleSettings {
  preference: LocalePreference;
  locale: Locale;
  systemLocale: Locale;
  setPreference: (preference: LocalePreference) => void;
}

const LocaleContext = createContext<LocaleSettings | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<LocalePreference>(readPreference);
  const systemLocale = detectSystemLocale(navigator.languages);
  const locale = resolveLocale(preference, navigator.languages);

  const setPreference = useCallback((next: LocalePreference) => {
    if (next === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
    setPreferenceState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    // The server needs it for models that write "like the app" (Settings, agent language).
    api.setLanguage({ app: locale }).catch(() => {});
  }, [locale]);

  const settings = useMemo(
    () => ({ preference, locale, systemLocale, setPreference }),
    [preference, locale, systemLocale, setPreference],
  );

  return (
    <LocaleContext value={settings}>
      <IntlProvider locale={locale} defaultLocale={SOURCE_LOCALE} messages={catalogs[locale]}>
        {children}
      </IntlProvider>
    </LocaleContext>
  );
}

export function useLocaleSettings(): LocaleSettings {
  const settings = useContext(LocaleContext);
  if (!settings) throw new Error("useLocaleSettings must be used inside <LocaleProvider>");
  return settings;
}

/** Typed message lookup: `t("nav.hub")`, `t("placeholder.milestone", { milestone: "M4" })`. */
export function useT() {
  const intl = useIntl();
  return useCallback(
    (id: MessageKey, values?: Record<string, string | number>) => intl.formatMessage({ id }, values),
    [intl],
  );
}
