/**
 * Streak moments: the daily goal reached (flame ignites, counter rolls, today fills), a freeze
 * earned, and milestones. The only places in Sokra with particles and overshoot; see README › Motion.
 */
import type { StreakDto } from "@sokra/shared";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { burst } from "@/lib/particles.ts";
import { cn } from "@/lib/utils.ts";
import { Flame, FreezeCrystal, MilestoneBadge } from "./icons.tsx";
import { DayDot, useDayLabel, WeekStrip } from "./StreakWidgets.tsx";

/** A number that rolls from `from` to `to` (or just shows `to` without animation). */
export function RollingNumber({
  from,
  to,
  animate,
  delay = 0,
  className,
}: {
  from: number;
  to: number;
  animate: boolean;
  delay?: number;
  className?: string;
}) {
  if (!animate || from === to) return <span className={cn("tabular-nums", className)}>{to}</span>;
  return (
    <span className={cn("inline-block h-[1lh] overflow-hidden align-top tabular-nums", className)}>
      <span className="block animate-roll" style={{ animationDelay: `${delay}ms` }}>
        <span className="block">{from}</span>
        <span className="block">{to}</span>
      </span>
    </span>
  );
}

export interface GoalMoment {
  from: number;
  to: number;
  freezeEarned: boolean;
  milestone: number | null;
}

/** Shown in the review when today's goal is reached. */
export function GoalReached({
  streak,
  moment,
  reviewed,
  minutes,
  left,
  animate,
  onContinue,
}: {
  streak: StreakDto;
  moment: GoalMoment;
  reviewed: number;
  minutes: number;
  left: number;
  animate: boolean;
  onContinue: () => void;
}) {
  const t = useT();
  const label = useDayLabel();
  const flame = useRef<HTMLDivElement>(null);
  const today = useRef<HTMLDivElement>(null);
  const crystal = useRef<HTMLDivElement>(null);
  const counter = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!animate) return;
    const timers = [
      window.setTimeout(() => {
        if (flame.current)
          burst(flame.current, [
            { type: "implode", n: 22, spread: 380, dist: 110 },
            { type: "ring", n: 2, delay: 480, size: 40, grow: 7 },
            { type: "spark", n: 44, delay: 480, spread: 120, dist: 170, gravity: 70 },
            { type: "line", n: 18, delay: 480, spread: 60, dist: 190 },
            { type: "ember", n: 34, delay: 750, spread: 3800, dist: 150, width: 70 },
            { type: "glint", n: 10, delay: 650, spread: 1200, dist: 95 },
          ]);
      }, 100),
      window.setTimeout(() => {
        if (counter.current)
          burst(counter.current, [
            { type: "glint", n: 6, spread: 400, dist: 70 },
            { type: "spark", n: 12, dist: 70, gravity: 30 },
          ]);
      }, 720),
      window.setTimeout(() => {
        if (today.current)
          burst(today.current, [
            { type: "ring", n: 1, size: 40, grow: 2.2 },
            { type: "spark", n: 18, dist: 60, gravity: 25 },
            { type: "glint", n: 3, delay: 50, spread: 300, dist: 30 },
          ]);
      }, 950),
    ];
    if (moment.freezeEarned)
      timers.push(
        window.setTimeout(() => {
          if (crystal.current)
            burst(crystal.current, [
              { type: "implode", n: 30, spread: 500, dist: 150, palette: "ice" },
              { type: "ring", n: 2, delay: 520, size: 50, grow: 6, palette: "ice" },
              { type: "shard", n: 40, delay: 520, spread: 120, dist: 190, gravity: 50, palette: "ice" },
              { type: "snow", n: 20, delay: 700, spread: 2400, width: 340, dist: 200 },
              { type: "glint", n: 12, delay: 800, spread: 1800, dist: 95, palette: "ice" },
            ]);
        }, 1600),
      );
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [animate, moment.freezeEarned]);

  return (
    <div className="flex flex-col gap-5">
      <section
        className={cn(
          "flex flex-col items-center gap-5 rounded-xl border bg-card px-10 py-9 text-center shadow-sm",
          animate && "animate-rise",
        )}
        aria-live="polite"
      >
        <div className="flex items-center gap-2.5 font-semibold text-rate-good">
          <Check className="size-5" aria-hidden />
          {t("streak.goalReached")}
        </div>
        <p className="type-small text-muted-foreground">
          {t("streak.goalSummary", { count: reviewed, minutes })}
          {left > 0 && ` · ${t("streak.moreDue", { count: left })}`}
        </p>
        <div ref={flame} className="relative flex size-[132px] items-center justify-center">
          <div
            className={cn(
              "absolute inset-1.5 rounded-full bg-[radial-gradient(circle,color-mix(in_oklab,var(--streak-tip)_35%,transparent),transparent_70%)]",
              animate && "animate-glow-in [animation-delay:580ms]",
            )}
          />
          <div className={cn("flex origin-bottom", animate && "animate-ignite")}>
            <div className={cn("flex origin-bottom", animate && "animate-flicker [animation-delay:1s]")}>
              <Flame size={104} />
            </div>
          </div>
        </div>
        <div ref={counter} className="flex items-baseline gap-2.5">
          <RollingNumber
            from={moment.from}
            to={moment.to}
            animate={animate}
            delay={650}
            className="text-[64px] leading-[64px] font-bold tracking-tight"
          />
          <span className="text-xl font-semibold text-muted-foreground">
            {t("streak.unit", { count: moment.to })}
          </span>
        </div>
        <WeekStrip
          streak={streak}
          renderDot={(d, isToday) =>
            isToday ? (
              <div ref={today}>
                <DayDot
                  state={d.state}
                  label={label(d.state)}
                  className={cn(animate && "animate-pop-in [animation-delay:900ms]")}
                />
              </div>
            ) : (
              <DayDot state={d.state} label={label(d.state)} />
            )
          }
        />
        {moment.freezeEarned ? (
          <div className="flex flex-col items-center gap-2">
            <div ref={crystal} className={cn("flex", animate && "animate-hex-in [animation-delay:2100ms]")}>
              <FreezeCrystal size={88} />
            </div>
            <b className="type-heading">{t("streak.freezeEarned")}</b>
            <span className="text-muted-foreground">
              {t("streak.freezeEarnedHint", { have: streak.freezes.have, max: streak.freezes.max })}
            </span>
          </div>
        ) : (
          <div className="flex w-full max-w-md items-center gap-2.5 type-small text-muted-foreground">
            <FreezeCrystal size={20} />
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full bg-gradient-to-r from-freeze-light to-freeze"
                style={{ width: `${(streak.freezes.progress / streak.freezes.every) * 100}%` }}
              />
            </div>
            <span>
              {streak.freezes.have >= streak.freezes.max
                ? t("streak.freezesFull")
                : t("streak.nextFreeze", { count: streak.freezes.every - streak.freezes.progress })}
            </span>
          </div>
        )}
      </section>
      <div className={cn("flex justify-center gap-3", animate && "animate-fade-up [animation-delay:1.2s]")}>
        <Button asChild variant="outline">
          <Link to="/">{t("review.backToHub")}</Link>
        </Button>
        {left > 0 && (
          <Button onClick={onContinue}>
            {t("streak.keepReviewing", { count: left })}
            <ArrowRight aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

/** A streak milestone: larger than the daily moment, a few times a year. */
export function MilestoneDialog({
  days,
  streak,
  animate,
  onClose,
}: {
  days: number;
  streak: StreakDto;
  animate: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const badge = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!animate) return;
    const timer = window.setTimeout(() => {
      if (badge.current)
        burst(badge.current, [
          { type: "implode", n: 30, spread: 520, dist: 170 },
          { type: "ring", n: 3, delay: 630, size: 60, grow: 6 },
          { type: "spark", n: 60, delay: 630, spread: 150, dist: 260, gravity: 90 },
          { type: "line", n: 26, delay: 630, spread: 80, dist: 260 },
          { type: "glint", n: 16, delay: 800, spread: 2600, dist: 140 },
          { type: "ember", n: 36, delay: 1000, spread: 4000, dist: 180, width: 160 },
        ]);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [animate]);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-w-[520px] flex-col items-center gap-3.5 overflow-hidden px-10 pt-9 pb-7 text-center">
        <div className="relative flex size-[220px] items-center justify-center">
          <div
            className={cn(
              "absolute -inset-14 rounded-full bg-[repeating-conic-gradient(color-mix(in_oklab,var(--streak-tip)_22%,transparent)_0_8deg,transparent_8deg_22deg)] [mask:radial-gradient(circle,#000_25%,transparent_68%)]",
              animate && "animate-[fade-in_500ms_linear_850ms_both,spin_9s_linear_850ms_infinite]",
            )}
          />
          <div
            ref={badge}
            className={cn("relative flex", animate && "animate-hex-in [animation-delay:750ms]")}
          >
            <MilestoneBadge days={days} size={150} />
          </div>
        </div>
        <span className="type-label uppercase text-muted-foreground">{t("streak.milestone.label")}</span>
        <DialogTitle className="type-title">{t("streak.count", { count: days })}</DialogTitle>
        <DialogDescription>
          {t(`streak.milestone.text.${days}` as "streak.milestone.text.7")}
        </DialogDescription>
        <div className="flex gap-2">
          {streak.milestones.map((m) => (
            <MilestoneBadge key={m.days} days={m.days} size={40} locked={!m.reachedOn} />
          ))}
        </div>
        <Button onClick={onClose}>{t("streak.continue")}</Button>
      </DialogContent>
    </Dialog>
  );
}
