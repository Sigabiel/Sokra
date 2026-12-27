import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import {
  ChartColumn,
  ChevronRight,
  Earth,
  Flame,
  Globe,
  KeyRound,
  type LucideIcon,
  Palette,
  Plug,
  RefreshCw,
  Repeat,
  Search,
  Smartphone,
  User,
  Users,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect } from "react";
import { AppBar } from "@/components/AppBar.tsx";
import { Page } from "@/components/Page.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useLocaleSettings, useT } from "@/i18n/LocaleProvider.tsx";
import { isLocale, LANGUAGE_NAMES, type MessageKey, SUPPORTED_LOCALES } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { useThemePreference } from "@/lib/theme.ts";
import { cn } from "@/lib/utils.ts";
import { useAuthState } from "@/views/auth/AuthGate.tsx";
import { RowGroup } from "@/views/more/MoreView.tsx";
import { AccountSection } from "./AccountSection.tsx";
import { AppSection } from "./AppSection.tsx";
import { ModelsTable } from "./ModelsSection.tsx";
import { ProvidersSection } from "./ProvidersSection.tsx";
import { Section } from "./Section.tsx";
import { SemanticSection } from "./SemanticSection.tsx";
import { SignInSection } from "./SignInSection.tsx";
import { StreakSection } from "./StreakSection.tsx";
import { ThemingSection } from "./ThemingSection.tsx";
import { UsageSection } from "./UsageSection.tsx";
import { UsersSection } from "./UsersSection.tsx";
import { WebSection } from "./WebSection.tsx";

/** Section nav as in docs/mockups/Settings.html; sections marked later have no content yet. */
const NAV: {
  id: string;
  label: MessageKey;
  icon: LucideIcon;
  /** Phones group the index into cards. */
  group: number;
  later?: boolean;
  admin?: boolean;
}[] = [
  { id: "account", label: "settings.account.title", icon: User, group: 0 },
  { id: "users", label: "settings.users.title", icon: Users, group: 0, admin: true },
  { id: "signin", label: "settings.signIn.title", icon: KeyRound, group: 0, admin: true },
  { id: "providers", label: "settings.providers.title", icon: Plug, group: 1 },
  { id: "usage", label: "settings.usage.title", icon: ChartColumn, group: 1 },
  { id: "semantic", label: "settings.semantic.title", icon: Search, group: 1 },
  { id: "web", label: "settings.web.title", icon: Earth, group: 1 },
  { id: "streak", label: "settings.streak.title", icon: Flame, group: 2 },
  { id: "srs", label: "settings.srs.title", icon: Repeat, group: 2, later: true },
  { id: "theming", label: "settings.theming.title", icon: Palette, group: 2 },
  { id: "language", label: "settings.language.title", icon: Globe, group: 2 },
  { id: "app", label: "settings.app.title", icon: Smartphone, group: 2 },
  { id: "sync", label: "settings.sync.title", icon: RefreshCw, group: 2, later: true },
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
        <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Label htmlFor="locale">{t("settings.language.label")}</Label>
          <Select
            value={preference}
            onValueChange={(value) => setPreference(isLocale(value) ? value : "system")}
          >
            <SelectTrigger id="locale" className="w-full md:w-72">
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Label htmlFor="agent-language">{t("settings.agentLanguage.label")}</Label>
          <Select value={language.data.agent} onValueChange={(value) => save.mutate(value)}>
            <SelectTrigger id="agent-language" className="w-full md:w-72">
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
  const isMobile = useIsMobile();
  const hash = useLocation({ select: (l) => l.hash });
  const { locale } = useLocaleSettings();
  const theme = useThemePreference();
  // Phones open a section as its own page: start it at the top, not at its anchor.
  useEffect(() => {
    if (isMobile && hash) window.scrollTo(0, 0);
  }, [isMobile, hash]);
  // Users and sign-in exist only online, for admins.
  const admin = auth?.mode === "online" && auth.user?.role === "admin";
  const nav = NAV.filter((item) => admin || !item.admin);
  const sections: Record<string, ReactNode> = {
    account: <AccountSection />,
    users: admin && <UsersSection />,
    signin: admin && <SignInSection />,
    providers: (
      <ProvidersSection>
        <ModelsTable />
      </ProvidersSection>
    ),
    usage: <UsageSection />,
    semantic: <SemanticSection />,
    web: <WebSection />,
    streak: <StreakSection />,
    srs: (
      <Section id="srs" title={t("settings.srs.title")} description={t("settings.srs.description")}>
        {null}
      </Section>
    ),
    theming: <ThemingSection />,
    language: <LanguageSection />,
    app: <AppSection />,
  };

  // Phones: an index of the sections; each one opens as its own page (docs/mockups/Mobile.html).
  if (isMobile) {
    const open = nav.find((item) => item.id === hash && !item.later);
    if (open)
      return (
        <div className="flex flex-col gap-2 px-4 pb-8">
          <AppBar back="/settings" title={t(open.label)} />
          {sections[open.id]}
        </div>
      );
    const user = auth?.mode === "online" ? auth.user : null;
    return (
      <Page title={t("view.settings.title")} back="/more">
        {user && (
          <div className="flex items-center gap-3">
            <span className="flex size-12 items-center justify-center rounded-full bg-accent type-heading text-primary">
              {(user.name || user.email || "?").slice(0, 1).toUpperCase()}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-semibold">{user.name}</span>
              <span className="truncate type-small text-muted-foreground">{user.email}</span>
            </span>
          </div>
        )}
        {[0, 1, 2].map((group) => (
          <RowGroup key={group}>
            {nav
              .filter((item) => item.group === group)
              .map(({ id, label, icon: Icon, later }) => {
                const inner = (
                  <>
                    <span className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <span className={cn("flex-1", !later && "font-medium")}>{t(label)}</span>
                    {later ? (
                      <span className="type-small">{t("settings.nav.later")}</span>
                    ) : (
                      <>
                        {id === "theming" && (
                          <span className="type-small text-muted-foreground">
                            {t(`settings.theming.${theme}`)}
                          </span>
                        )}
                        {id === "language" && (
                          <span className="type-small text-muted-foreground">{LANGUAGE_NAMES[locale]}</span>
                        )}
                        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                      </>
                    )}
                  </>
                );
                return (
                  <li key={id}>
                    {later ? (
                      <span className="flex min-h-14 items-center gap-3 px-4 text-muted-foreground">
                        {inner}
                      </span>
                    ) : (
                      <Link
                        to="/settings"
                        hash={id}
                        hashScrollIntoView={false}
                        className="flex min-h-14 items-center gap-3 px-4 hover:bg-muted"
                      >
                        {inner}
                      </Link>
                    )}
                  </li>
                );
              })}
          </RowGroup>
        ))}
      </Page>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-10 py-8">
      <h1 className="type-display">{t("view.settings.title")}</h1>
      <div className="grid grid-cols-[13rem_1fr] gap-10">
        <nav aria-label={t("settings.nav.label")} className="sticky top-8 flex flex-col gap-1 self-start">
          {nav.map((item) => (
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
          {NAV.map((item) => sections[item.id] && <Fragment key={item.id}>{sections[item.id]}</Fragment>)}
        </div>
      </div>
    </div>
  );
}
