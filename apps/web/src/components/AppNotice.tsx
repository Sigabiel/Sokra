import { Bell, MonitorDown, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useReminders } from "@/hooks/use-reminders.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { install, useInstallState } from "@/lib/pwa.ts";

/** Dismissed offers, per device: the notice does not come back once closed. */
const DISMISSED_KEY = "sokra.appNotice.dismissed";

function dismissed(): string[] {
  try {
    return JSON.parse(localStorage.getItem(DISMISSED_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

/**
 * Sidebar footer offer, one at a time: install Sokra as an app when the browser allows it; once it
 * runs as the installed app, turn on reminders. Settings has both permanently.
 */
export function AppNotice() {
  const t = useT();
  const state = useInstallState();
  const reminders = useReminders();
  const [closed, setClosed] = useState(dismissed);

  const offer =
    state === "available"
      ? "install"
      : state === "installed" &&
          reminders.support === "ready" &&
          !reminders.loading &&
          !reminders.enabled &&
          reminders.permission !== "denied"
        ? "reminders"
        : null;
  if (!offer || closed.includes(offer)) return null;

  const close = () => {
    const next = [...closed, offer];
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
    setClosed(next);
  };
  const Icon = offer === "install" ? MonitorDown : Bell;

  return (
    <div
      className="mb-2 flex flex-col gap-2 rounded-md border bg-card px-2.5 py-2 type-small"
      data-testid="app-notice"
    >
      <div className="flex items-start gap-1.5">
        <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span className="flex-1">{t(offer === "install" ? "appNotice.install" : "appNotice.reminders")}</span>
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("appNotice.dismiss")}
          onClick={close}
        >
          <X aria-hidden className="size-3.5" />
        </button>
      </div>
      {offer === "reminders" && (reminders.failed || reminders.denied) && (
        <p className="text-rate-again">
          {t(reminders.denied ? "settings.reminders.denied" : "settings.reminders.failed")}
        </p>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={reminders.toggle.isPending}
        onClick={() => (offer === "install" ? void install() : reminders.toggle.mutate(true))}
      >
        {t(offer === "install" ? "appNotice.installButton" : "appNotice.remindersButton")}
      </Button>
    </div>
  );
}
