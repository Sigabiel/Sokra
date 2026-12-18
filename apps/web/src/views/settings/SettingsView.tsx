import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useLocaleSettings, useT } from "@/i18n/LocaleProvider.tsx";
import { isLocale, LANGUAGE_NAMES, type MessageKey, SUPPORTED_LOCALES } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { useAuthState } from "@/views/auth/AuthGate.tsx";
import { AccountSection } from "./AccountSection.tsx";
import { ModelsTable } from "./ModelsSection.tsx";
import { ProvidersSection } from "./ProvidersSection.tsx";
import { Section } from "./Section.tsx";
import { SemanticSection } from "./SemanticSection.tsx";
import { SignInSection } from "./SignInSection.tsx";
import { StreakSection } from "./StreakSection.tsx";
import { UsageSection } from "./UsageSection.tsx";
import { UsersSection } from "./UsersSection.tsx";
import { WebSection } from "./WebSection.tsx";

/** Section nav as in docs/mockups/Settings.html; sections marked later have no content yet. */
const NAV: { id: string; label: MessageKey; later?: boolean; admin?: boolean }[] = [
  { id: "account", label: "settings.account.title" },
  { id: "users", label: "settings.users.title", admin: true },
  { id: "signin", label: "settings.signIn.title", admin: true },
  { id: "providers", label: "settings.providers.title" },
  { id: "usage", label: "settings.usage.title" },
  { id: "semantic", label: "settings.semantic.title" },
  { id: "web", label: "settings.web.title" },
  { id: "streak", label: "settings.streak.title" },
  { id: "srs", label: "settings.srs.title", later: true },
  { id: "language", label: "settings.language.title" },
  { id: "sync", label: "settings.sync.title", later: true },
];

function LanguageSection() {
  const t = useT();
  const { preference, systemLocale, setPreference } = useLocaleSettings();
  return (
    <Section
      id="language"
      title={t("settings.language.title")}
      description={t("settings.language.description")}
    >
      <Card className="py-4 shadow-none">
        <CardContent className="flex items-center gap-4">
          <Label htmlFor="locale">{t("settings.language.label")}</Label>
          <Select
            value={preference}
            onValueChange={(value) => setPreference(isLocale(value) ? value : "system")}
          >
            <SelectTrigger id="locale" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="system">
                {t("settings.language.system", { language: LANGUAGE_NAMES[systemLocale] })}
              </SelectItem>
              {SUPPORTED_LOCALES.map((locale) => (
                <SelectItem key={locale} value={locale} lang={locale}>
                  {LANGUAGE_NAMES[locale]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>
      <AgentLanguage />
    </Section>
  );
}

/** Language the models write in: concepts, topics, later tutor and cards. */
function AgentLanguage() {
  const t = useT();
  const { locale } = useLocaleSettings();
  const queryClient = useQueryClient();
  const language = useQuery({ queryKey: ["language"], queryFn: api.language });
  const save = useMutation({
    mutationFn: (agent: string) => api.setLanguage({ agent }),
    onSuccess: (data) => queryClient.setQueryData(["language"], data),
  });
  if (!language.data) return null;
  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center gap-4">
          <Label htmlFor="agent-language">{t("settings.agentLanguage.label")}</Label>
          <Select value={language.data.agent} onValueChange={(value) => save.mutate(value)}>
            <SelectTrigger id="agent-language" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="app">
                {t("settings.agentLanguage.app", { language: LANGUAGE_NAMES[locale] })}
              </SelectItem>
              <SelectItem value="material">{t("settings.agentLanguage.material")}</SelectItem>
              {SUPPORTED_LOCALES.map((code) => (
                <SelectItem key={code} value={code} lang={code}>
                  {LANGUAGE_NAMES[code]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="type-small text-muted-foreground">{t("settings.agentLanguage.note")}</p>
      </CardContent>
    </Card>
  );
}

export function SettingsView() {
  const t = useT();
  const auth = useAuthState().data;
  // Users and sign-in exist only online, for admins.
  const admin = auth?.mode === "online" && auth.user?.role === "admin";
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-10 py-8">
      <h1 className="type-display">{t("view.settings.title")}</h1>
      <div className="grid grid-cols-[13rem_1fr] gap-10">
        <nav aria-label={t("settings.nav.label")} className="sticky top-8 flex flex-col gap-1 self-start">
          {NAV.filter((item) => admin || !item.admin).map((item) => (
            <a
              key={item.id}
              href={item.later ? undefined : `#${item.id}`}
              aria-disabled={item.later || undefined}
              className={
                item.later
                  ? "flex items-center justify-between rounded-md px-2.5 py-1.5 text-muted-foreground"
                  : "flex items-center justify-between rounded-md px-2.5 py-1.5 hover:bg-secondary"
              }
            >
              {t(item.label)}
              {item.later && <span className="type-small">{t("settings.nav.later")}</span>}
            </a>
          ))}
        </nav>
        <div className="flex min-w-0 flex-col gap-14">
          <AccountSection />
          {admin && <UsersSection />}
          {admin && <SignInSection />}
          <ProvidersSection>
            <ModelsTable />
          </ProvidersSection>
          <UsageSection />
          <SemanticSection />
          <WebSection />
          <StreakSection />
          <Section id="srs" title={t("settings.srs.title")} description={t("settings.srs.description")}>
            {null}
          </Section>
          <LanguageSection />
        </div>
      </div>
    </div>
  );
}
