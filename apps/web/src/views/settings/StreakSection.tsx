import type { StreakSettings } from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { FreezeCrystal } from "@/components/streak/icons.tsx";
import { slots } from "@/components/streak/StreakWidgets.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Label } from "@/components/ui/label.tsx";
import { STREAK_KEY, STREAK_SETTINGS_KEY, useStreak, useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { Section } from "./Section.tsx";

/** Daily goal, whether the streak shows, and whether its moments animate. */
export function StreakSection() {
  const t = useT();
  const queryClient = useQueryClient();
  const settings = useStreakSettings();
  const streak = useStreak().data;
  const save = useMutation({
    mutationFn: (change: Partial<StreakSettings>) => api.setStreakSettings(change),
    onSuccess: (data) => {
      queryClient.setQueryData(STREAK_SETTINGS_KEY, data);
      void queryClient.invalidateQueries({ queryKey: STREAK_KEY });
    },
  });
  const goal = settings.dailyGoal;
  const step = (n: number) => save.mutate({ dailyGoal: Math.min(500, Math.max(1, goal + n)) });
  return (
    <Section id="streak" title={t("settings.streak.title")} description={t("settings.streak.description")}>
      <Card className="py-2 shadow-none">
        <CardContent className="flex flex-col divide-y">
          <div className="flex items-center justify-between gap-6 py-4">
            <div className="flex flex-col gap-0.5">
              <span className="font-semibold" id="goal-label">
                {t("settings.streak.goal")}
              </span>
              <span className="type-small text-muted-foreground">{t("settings.streak.goalHint")}</span>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <fieldset
                className="m-0 flex items-center overflow-hidden rounded-md border border-line-strong p-0"
                aria-labelledby="goal-label"
              >
                <button
                  type="button"
                  className="flex size-9 items-center justify-center hover:bg-muted"
                  onClick={() => step(goal > 10 ? -5 : -1)}
                  aria-label={t("settings.streak.less")}
                >
                  <Minus className="size-4" />
                </button>
                <output className="min-w-14 border-x text-center leading-9 font-semibold tabular-nums">
                  {goal}
                </output>
                <button
                  type="button"
                  className="flex size-9 items-center justify-center hover:bg-muted"
                  onClick={() => step(goal >= 10 ? 5 : 1)}
                  aria-label={t("settings.streak.more")}
                >
                  <Plus className="size-4" />
                </button>
              </fieldset>
              <span className="type-small text-muted-foreground">{t("settings.streak.perDay")}</span>
            </div>
          </div>
          {(
            [
              ["show", "settings.streak.show", "settings.streak.showHint"],
              ["animations", "settings.streak.animations", "settings.streak.animationsHint"],
            ] as const
          ).map(([key, label, hint]) => (
            <div key={key} className="flex items-center justify-between gap-6 py-4">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor={`streak-${key}`} className="font-semibold">
                  {t(label)}
                </Label>
                <span className="type-small text-muted-foreground">{t(hint)}</span>
              </div>
              <Checkbox
                id={`streak-${key}`}
                checked={settings[key]}
                onCheckedChange={(checked) => save.mutate({ [key]: checked === true })}
              />
            </div>
          ))}
          {streak && (
            <div className="flex items-center justify-between gap-6 py-4">
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold">{t("settings.streak.freezes")}</span>
                <span className="type-small text-muted-foreground">
                  {t("streak.rules.freeze", { every: streak.freezes.every, max: streak.freezes.max })}
                </span>
              </div>
              <span className="flex items-center gap-1.5">
                {slots(streak.freezes.max).map(({ id, i }) => (
                  <FreezeCrystal key={id} size={24} empty={i >= streak.freezes.have} />
                ))}
                <span className="type-small text-muted-foreground">
                  {t("streak.ofMax", { have: streak.freezes.have, max: streak.freezes.max })}
                </span>
              </span>
            </div>
          )}
        </CardContent>
      </Card>
    </Section>
  );
}
