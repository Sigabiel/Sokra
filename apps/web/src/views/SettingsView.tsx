import { Page, Placeholder } from "@/components/Page.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useLocaleSettings, useT } from "@/i18n/LocaleProvider.tsx";
import { isLocale, LANGUAGE_NAMES, SUPPORTED_LOCALES } from "@/i18n/locales.ts";

export function SettingsView() {
  const t = useT();
  const { preference, systemLocale, setPreference } = useLocaleSettings();

  return (
    <Page title={t("view.settings.title")} description={t("view.settings.description")}>
      <Card className="max-w-2xl shadow-none">
        <CardHeader>
          <CardTitle className="type-heading">{t("settings.language.title")}</CardTitle>
          <CardDescription>{t("settings.language.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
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
      <Placeholder>{t("settings.providers.later", { milestone: "M3" })}</Placeholder>
    </Page>
  );
}
