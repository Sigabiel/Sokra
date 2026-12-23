import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { useReminders } from "@/hooks/use-reminders.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { type InstallState, install, useInstallState } from "@/lib/pwa.ts";
import { Section } from "./Section.tsx";

const INSTALL_STATUS: Record<InstallState, MessageKey> = {
  installed: "settings.app.installed",
  available: "settings.app.available",
  ios: "settings.app.ios",
  unsupported: "settings.app.unsupported",
  insecure: "settings.app.insecure",
};

/** Installing Sokra as an app on this device, and daily reminder notifications. */
export function AppSection() {
  const t = useT();
  const state = useInstallState();
  return (
    <Section id="app" title={t("settings.app.title")} description={t("settings.app.description")}>
      <Card className="py-4 shadow-none">
        <CardContent className="flex items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="font-medium">{t("settings.app.install")}</p>
            <p className="type-small text-muted-foreground" data-testid="install-state">
              {t(INSTALL_STATUS[state])}
            </p>
          </div>
          {state === "available" && (
            <Button variant="outline" onClick={() => void install()}>
              {t("settings.app.installButton")}
            </Button>
          )}
        </CardContent>
      </Card>
      <RemindersCard />
    </Section>
  );
}

function RemindersCard() {
  const t = useT();
  const reminders = useReminders();
  const { support, enabled, config } = reminders;

  return (
    <Card className="py-4 shadow-none">
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1" aria-live="polite">
            <p className="font-medium">{t("settings.reminders.title")}</p>
            <p className="type-small text-muted-foreground">
              {support === "ios-install"
                ? t("settings.reminders.iosInstall")
                : support === "unsupported"
                  ? t("settings.reminders.unsupported")
                  : reminders.denied
                    ? t("settings.reminders.denied")
                    : enabled
                      ? t("settings.reminders.on", { time: config?.time ?? "" })
                      : t("settings.reminders.off")}
            </p>
            {reminders.failed && (
              <p className="type-small text-rate-again">{t("settings.reminders.failed")}</p>
            )}
          </div>
          {support === "ready" &&
            !reminders.loading &&
            (enabled ? (
              <Button
                variant="outline"
                disabled={reminders.toggle.isPending}
                onClick={() => reminders.toggle.mutate(false)}
              >
                {t("settings.reminders.disable")}
              </Button>
            ) : (
              <Button
                disabled={reminders.toggle.isPending || reminders.permission === "denied"}
                onClick={() => reminders.toggle.mutate(true)}
              >
                {t("settings.reminders.enable")}
              </Button>
            ))}
        </div>

        {config && (
          <div className="flex flex-wrap items-center gap-4">
            <Label htmlFor="reminder-time">{t("settings.reminders.time")}</Label>
            <Input
              id="reminder-time"
              type="time"
              className="w-32"
              defaultValue={config.time}
              key={config.time}
              onBlur={(e) => {
                const value = e.currentTarget.value;
                if (/^\d\d:\d\d$/.test(value) && value !== config.time) reminders.setTime.mutate(value);
              }}
            />
            {enabled && (
              <Button
                variant="outline"
                disabled={reminders.test.isPending}
                onClick={() => reminders.test.mutate()}
              >
                {t("settings.reminders.test")}
              </Button>
            )}
            {reminders.test.isError && (
              <span className="type-small text-rate-again">{t("settings.reminders.testFailed")}</span>
            )}
          </div>
        )}

        <p className="type-small text-muted-foreground">
          {t("settings.reminders.note", { devices: config?.devices ?? 0 })}
        </p>
      </CardContent>
    </Card>
  );
}
