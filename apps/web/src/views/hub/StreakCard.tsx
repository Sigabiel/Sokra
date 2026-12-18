import type { StreakDto } from "@sokra/shared";
import { Moon, Trophy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Flame, Snowflake } from "@/components/streak/icons.tsx";
import {
  addDays,
  DayDot,
  FreezeInventory,
  parseDay,
  useDayLabel,
  WeekStrip,
} from "@/components/streak/StreakWidgets.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { markSeen, seen, useStreak, useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { burst, celebrationsOn } from "@/lib/particles.ts";
import { cn } from "@/lib/utils.ts";

/** A freeze covered one of the last two days and the learner has not seen it yet. */
function freshFreeze(s: StreakDto): string | null {
  const used = s.freezes.lastUsed;
  if (!used || used < addDays(s.today, -2) || seen(`used-${used}`)) return null;
  return used;
}

function freshLoss(s: StreakDto): StreakDto["lost"] {
  const lost = s.lost;
  if (!lost || s.current > 1 || lost.endedOn < addDays(s.today, -3) || seen(`lost-${lost.endedOn}`))
    return null;
  return lost;
}

/** The streak on the hub: count, this week, freezes, and what today needs. */
export function StreakCard() {
  const t = useT();
  const intl = useIntl();
  const streak = useStreak().data;
  const settings = useStreakSettings();
  const label = useDayLabel();
  const [, rerender] = useState(0);
  const frozenDot = useRef<HTMLDivElement>(null);
  const crystal = useRef<HTMLDivElement>(null);
  const frozen = streak ? freshFreeze(streak) : null;
  const animate = celebrationsOn(settings.animations);
  const isMobile = useIsMobile();

  // Opening the hub after a covered day: frost spreads over it, with a few shards.
  useEffect(() => {
    if (!frozen || !animate) return;
    const timer = window.setTimeout(() => {
      if (frozenDot.current)
        burst(frozenDot.current, [
          { type: "ring", n: 2, size: 40, grow: 3, palette: "ice" },
          { type: "shard", n: 24, spread: 80, dist: 70, gravity: 20, palette: "ice" },
          { type: "glint", n: 6, delay: 150, spread: 500, dist: 34, palette: "ice" },
          { type: "snow", n: 10, delay: 200, spread: 1500, width: 120, dist: 80 },
        ]);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [frozen, animate]);

  if (!streak || !settings.show || streak.days.length === 0) return null;
  const lost = freshLoss(streak);
  const { goal } = streak;
  const left = Math.max(0, goal.target - goal.reviews);

  let notice: React.ReactNode = null;
  if (frozen) {
    notice = (
      <Notice
        tone="freeze"
        icon={<Snowflake size={20} />}
        action={
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              markSeen(`used-${frozen}`);
              rerender((n) => n + 1);
            }}
          >
            {t("streak.gotIt")}
          </Button>
        }
      >
        <b>{t("streak.notice.frozen", { day: intl.formatDate(parseDay(frozen), { weekday: "long" }) })}</b>{" "}
        {t("streak.notice.continues", { count: streak.current })}
      </Notice>
    );
  } else if (lost) {
    notice = (
      <Notice
        tone="lost"
        icon={<Moon className="size-[18px]" />}
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              markSeen(`lost-${lost.endedOn}`);
              rerender((n) => n + 1);
            }}
          >
            {t("streak.gotIt")}
          </Button>
        }
      >
        {t("streak.notice.lost", { count: lost.length, best: streak.best })}
      </Notice>
    );
  } else if (goal.state === "auto") {
    notice = (
      <Notice tone="streak" icon={<Flame state="auto" size={18} />}>
        {t("streak.notice.auto")}
      </Notice>
    );
  } else if (goal.state === "open") {
    notice = (
      <Notice
        tone="streak"
        icon={<Flame size={18} />}
        action={
          <div className="h-1.5 w-48 overflow-hidden rounded-full bg-card" aria-hidden>
            <div
              className="h-full rounded-full bg-gradient-to-r from-streak-tip to-streak"
              style={{ width: `${(goal.reviews / Math.max(1, goal.target)) * 100}%` }}
            />
          </div>
        }
      >
        {t("streak.notice.progress", {
          done: goal.reviews,
          target: goal.target,
          left,
          next: streak.current + 1,
        })}
      </Notice>
    );
  }

  // Phones: one row with the count and this week; today's progress as a bar below (docs/mockups/Mobile.html).
  if (isMobile)
    return (
      <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" aria-label={t("streak.title")}>
        {goal.state !== "open" && notice}
        <div className="flex items-center gap-3">
          <Flame size={30} state={streak.current ? "lit" : "ember"} />
          <div className="flex shrink-0 flex-col">
            <span className="text-[22px] leading-6 font-bold tabular-nums">{streak.current}</span>
            <span className="type-small text-muted-foreground">
              {t("streak.unit", { count: streak.current })}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <WeekStrip streak={streak} compact />
          </div>
        </div>
        {goal.state === "open" && (
          <div className="flex flex-col gap-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-gradient-to-r from-streak-tip to-streak"
                style={{ width: `${(goal.reviews / Math.max(1, goal.target)) * 100}%` }}
              />
            </div>
            <p className="type-small text-muted-foreground">
              {t("streak.notice.progress", {
                done: goal.reviews,
                target: goal.target,
                left,
                next: streak.current + 1,
              })}
            </p>
          </div>
        )}
      </section>
    );

  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-label={t("streak.title")}>
      {notice && <div className="px-4 pt-4 md:px-6">{notice}</div>}
      <div className="grid grid-cols-1 items-center gap-4 px-4 py-4 md:gap-6 md:px-6 md:py-5 lg:grid-cols-[auto_1fr_auto]">
        <div className="flex items-center gap-3.5">
          <Flame size={56} state={streak.current ? "lit" : "ember"} />
          <div className="flex flex-col">
            <span className="text-[44px] leading-[44px] font-bold tabular-nums">{streak.current}</span>
            <span className="text-muted-foreground">{t("streak.unit", { count: streak.current })}</span>
            <span className="mt-0.5 flex items-center gap-1 type-small text-muted-foreground">
              <Trophy className="size-3.5" aria-hidden />
              {t("streak.bestDays", { count: streak.best })}
            </span>
          </div>
        </div>
        <WeekStrip
          streak={streak}
          renderDot={(d, isToday) =>
            d.day === frozen ? (
              <DayDot state="missed" label={label("frozen")} className="overflow-visible">
                <div
                  ref={frozenDot}
                  className={cn(
                    "absolute inset-0 flex items-center justify-center rounded-full bg-freeze-soft",
                    animate && "animate-frost [animation-delay:600ms]",
                  )}
                >
                  <Snowflake size={20} />
                </div>
              </DayDot>
            ) : (
              <DayDot
                state={d.state}
                label={label(d.state)}
                progress={isToday ? { done: goal.reviews, target: goal.target } : undefined}
              />
            )
          }
        />
        <div ref={crystal}>
          <FreezeInventory streak={streak} />
        </div>
      </div>
    </section>
  );
}

function Notice({
  tone,
  icon,
  action,
  children,
}: {
  tone: "streak" | "freeze" | "lost";
  icon: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex animate-fade-up flex-wrap items-center gap-3 rounded-md px-4 py-3 type-small",
        tone === "streak" && "bg-streak-soft",
        tone === "freeze" && "bg-freeze-soft",
        tone === "lost" && "bg-muted",
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 basis-48">{children}</span>
      {action}
    </div>
  );
}
