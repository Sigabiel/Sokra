/** Streak building blocks: day dots, the week strip, freeze inventory, the header pill with its popover, and the sidebar entry. */
import type { StreakDayState, StreakDto } from "@sokra/shared";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";
import { useIntl } from "react-intl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet.tsx";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useStreak, useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";
import { Flame, FreezeCrystal, MilestoneBadge, Snowflake } from "./icons.tsx";

/** "YYYY-MM-DD" as a local date. */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Stable keys for a short run of identical items (freeze slots, calendar padding). */
export function slots(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `slot-${i}`, i }));
}

export type DotState = StreakDayState | "future" | "none";

/** One day as a round dot. Today, while open, shows a progress ring towards the goal. */
export function DayDot({
  state,
  progress,
  label,
  className,
  children,
  style,
}: {
  state: DotState;
  progress?: { done: number; target: number };
  label?: string;
  className?: string;
  children?: ReactNode;
  style?: CSSProperties;
}) {
  const ring = state === "open" && progress && progress.target > 0;
  const pct = ring ? Math.min(1, progress.done / progress.target) * 100 : 0;
  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-full md:size-10",
        (state === "done" || state === "auto") && "bg-streak-soft",
        state === "frozen" && "bg-freeze-soft",
        state === "missed" && "bg-muted",
        (state === "future" || state === "none") && "border-[1.5px] border-border",
        state === "open" && !ring && "border-2 border-dashed border-streak",
        className,
      )}
      style={ring ? { background: `conic-gradient(var(--streak) ${pct}%, var(--line) 0)`, ...style } : style}
    >
      {ring && (
        <span className="absolute inset-[3px] flex items-center justify-center rounded-full bg-card text-[11px] font-semibold text-streak-ink tabular-nums">
          {progress.done}/{progress.target}
        </span>
      )}
      {state === "done" && <Flame size={22} />}
      {state === "auto" && <Flame state="auto" size={22} />}
      {state === "frozen" && <Snowflake size={20} />}
      {children}
    </div>
  );
}

/** Monday to Sunday of the current week. */
export function weekOf(streak: StreakDto): { day: string; state: DotState }[] {
  const states = new Map(streak.days.map((d) => [d.day, d.state]));
  const today = parseDay(streak.today);
  const monday = addDays(streak.today, -((today.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    return { day, state: day > streak.today ? "future" : (states.get(day) ?? "none") };
  });
}

export function useDayLabel() {
  const t = useT();
  return (state: DotState) =>
    state === "future" || state === "none" ? undefined : t(`streak.state.${state}`);
}

export function WeekStrip({
  streak,
  renderDot,
  compact = false,
}: {
  streak: StreakDto;
  renderDot?: (day: { day: string; state: DotState }, isToday: boolean) => ReactNode;
  /** Small dots under one-letter weekdays, for the phone's streak row. */
  compact?: boolean;
}) {
  const t = useT();
  const intl = useIntl();
  const label = useDayLabel();
  return (
    <ol className="flex justify-center gap-1 md:gap-2.5" aria-label={t("streak.week")}>
      {weekOf(streak).map((d) => {
        const isToday = d.day === streak.today;
        return (
          <li key={d.day} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 md:w-12 md:flex-none">
            <span
              className={cn(
                "type-label uppercase",
                isToday ? "font-semibold text-foreground" : "text-muted-foreground",
              )}
            >
              {compact
                ? intl.formatDate(parseDay(d.day), { weekday: "narrow" })
                : isToday
                  ? t("streak.today")
                  : intl.formatDate(parseDay(d.day), { weekday: "short" })}
            </span>
            {renderDot?.(d, isToday) ?? (
              <DayDot
                state={d.state}
                label={label(d.state)}
                progress={isToday ? { done: streak.goal.reviews, target: streak.goal.target } : undefined}
                className={compact ? "size-6 md:size-6 [&>span]:hidden [&>svg]:size-3.5" : undefined}
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Freezes you hold, free slots, and progress to the next one. */
export function FreezeInventory({
  streak,
  slotRefs,
}: {
  streak: StreakDto;
  slotRefs?: (i: number) => (el: HTMLDivElement | null) => void;
}) {
  const t = useT();
  const { have, max, every, progress } = streak.freezes;
  const left = every - progress;
  return (
    <div className="flex min-w-52 flex-col gap-2">
      <span className="type-label uppercase text-muted-foreground">{t("streak.freezes", { have, max })}</span>
      <div className="flex items-center gap-2">
        {slots(max).map(({ id, i }) => (
          <div key={id} ref={slotRefs?.(i)} className="flex h-11 w-10 items-center justify-center">
            <FreezeCrystal size={34} empty={i >= have} />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full rounded-full bg-gradient-to-r from-freeze-light to-freeze transition-[width] duration-500"
            style={{ width: `${(progress / every) * 100}%` }}
          />
        </div>
        <span className="type-small text-muted-foreground">
          {have >= max ? t("streak.freezesFull") : t("streak.nextFreeze", { count: left })}
        </span>
      </div>
    </div>
  );
}

function MonthCalendar({ streak }: { streak: StreakDto }) {
  const t = useT();
  const intl = useIntl();
  const label = useDayLabel();
  const states = new Map(streak.days.map((d) => [d.day, d.state]));
  const today = parseDay(streak.today);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const first = streak.days[0] ? parseDay(streak.days[0].day) : today;
  const canBack = month > new Date(first.getFullYear(), first.getMonth(), 1);
  const canForward = month < new Date(today.getFullYear(), today.getMonth(), 1);
  const lead = (month.getDay() + 6) % 7;
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  // 2024-01-01 was a Monday.
  const weekdays = slots(7).map(({ id, i }) => ({
    id,
    label: intl.formatDate(new Date(2024, 0, 1 + i), { weekday: "narrow" }),
  }));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{intl.formatDate(month, { month: "long", year: "numeric" })}</span>
        <span className="flex gap-1">
          <button
            type="button"
            className="rounded p-1 hover:bg-muted disabled:opacity-30"
            disabled={!canBack}
            onClick={() => shift(-1)}
            aria-label={t("streak.prevMonth")}
          >
            <ChevronLeft className="size-4" />
          </button>
          <button
            type="button"
            className="rounded p-1 hover:bg-muted disabled:opacity-30"
            disabled={!canForward}
            onClick={() => shift(1)}
            aria-label={t("streak.nextMonth")}
          >
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {weekdays.map((w) => (
          <span key={w.id} className="type-label text-muted-foreground">
            {w.label}
          </span>
        ))}
        {slots(lead).map(({ id }) => (
          <span key={id} />
        ))}
        {Array.from({ length: count }, (_, i) => {
          const day = dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1));
          const state = states.get(day);
          const isToday = day === streak.today;
          return (
            <div
              key={day}
              role="img"
              aria-label={`${intl.formatDate(parseDay(day), { dateStyle: "medium" })}${state ? `, ${label(state)}` : ""}`}
              className={cn(
                "flex h-11 flex-col items-center justify-center rounded-lg text-xs text-muted-foreground",
                (state === "done" || state === "auto") && "bg-streak-soft text-streak-ink",
                state === "frozen" && "bg-freeze-soft text-freeze-ink",
                state === "missed" && "bg-muted",
                isToday &&
                  "font-semibold text-foreground outline-2 -outline-offset-2 outline-dashed outline-streak",
              )}
            >
              {state === "done" && <Flame size={15} />}
              {state === "auto" && <Flame state="auto" size={15} />}
              {state === "frozen" && <Snowflake size={14} />}
              <span>{i + 1}</span>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 type-small text-muted-foreground">
        <span className="flex items-center gap-1">
          <Flame size={14} />
          {t("streak.state.done")}
        </span>
        <span className="flex items-center gap-1">
          <Flame state="auto" size={14} />
          {t("streak.state.auto")}
        </span>
        <span className="flex items-center gap-1">
          <Snowflake size={13} />
          {t("streak.state.frozen")}
        </span>
        <span className="flex items-center gap-1">
          <i className="size-3 rounded-sm bg-muted" />
          {t("streak.state.missed")}
        </span>
      </div>
    </div>
  );
}

export function Milestones({ streak }: { streak: StreakDto }) {
  const t = useT();
  const intl = useIntl();
  return (
    <ul className="grid grid-cols-2 gap-3">
      {streak.milestones.map((m) => {
        const locked = !m.reachedOn;
        const togo = m.days - streak.current;
        return (
          <li
            key={m.days}
            className={cn(
              "flex flex-col items-center gap-1.5 rounded-xl p-3 text-center",
              locked ? "bg-background" : "bg-streak-soft",
            )}
          >
            <MilestoneBadge days={m.days} size={72} locked={locked} />
            <b>{t("streak.milestone.name", { days: m.days })}</b>
            <span className="type-small text-muted-foreground">
              {m.reachedOn
                ? t("streak.milestone.reached", {
                    date: intl.formatDate(parseDay(m.reachedOn), { dateStyle: "medium" }),
                  })
                : t("streak.milestone.togo", { count: togo })}
            </span>
            {locked && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full rounded-full bg-ember"
                  style={{ width: `${Math.max(0, (streak.current / m.days) * 100)}%` }}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Calendar, numbers, milestones and rules of the streak: the pill's popover, a sheet on phones. */
function StreakDetails({ streak }: { streak: StreakDto }) {
  const t = useT();
  const intl = useIntl();
  return (
    <>
      <div className="flex items-center gap-3">
        <Flame size={40} state={streak.current ? "lit" : "ember"} />
        <div className="flex flex-col">
          <span className="type-title">{t("streak.count", { count: streak.current })}</span>
          {streak.since && (
            <span className="type-small text-muted-foreground">
              {t("streak.since", {
                date: intl.formatDate(parseDay(streak.since), {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                }),
              })}
            </span>
          )}
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-2">
        {(
          [
            ["streak.current", streak.current],
            ["streak.best", streak.best],
            [
              "streak.freezesShort",
              t("streak.ofMax", { have: streak.freezes.have, max: streak.freezes.max }),
            ],
          ] as const
        ).map(([key, value]) => (
          <div key={key} className="flex flex-col rounded-md bg-muted px-3 py-2">
            <dt className="type-small text-muted-foreground">{t(key)}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <Tabs defaultValue="calendar">
        <TabsList className="w-full">
          <TabsTrigger value="calendar">{t("streak.calendar")}</TabsTrigger>
          <TabsTrigger value="milestones">{t("streak.milestones")}</TabsTrigger>
        </TabsList>
        <TabsContent value="calendar" className="pt-2">
          <MonthCalendar streak={streak} />
        </TabsContent>
        <TabsContent value="milestones" className="pt-2">
          <Milestones streak={streak} />
        </TabsContent>
      </Tabs>
      <div className="flex flex-col gap-1.5 border-t pt-3 type-small">
        <p>{t("streak.rules.goal", { goal: streak.goal.dailyGoal })}</p>
        <p>{t("streak.rules.freeze", { every: streak.freezes.every, max: streak.freezes.max })}</p>
      </div>
    </>
  );
}

/**
 * Opens the streak details from any trigger: a popover next to it, a bottom sheet on phones.
 * Renders nothing while the streak is hidden in Settings.
 */
export function StreakPanel({ trigger }: { trigger: (streak: StreakDto) => ReactNode }) {
  const t = useT();
  const isMobile = useIsMobile();
  const streak = useStreak().data;
  const settings = useStreakSettings();
  if (!streak || !settings.show) return null;
  if (isMobile)
    return (
      <Sheet>
        <SheetTrigger asChild>{trigger(streak)}</SheetTrigger>
        <SheetContent side="bottom" className="flex flex-col gap-4 px-4 pt-2">
          <SheetTitle className="sr-only">{t("streak.count", { count: streak.current })}</SheetTitle>
          <StreakDetails streak={streak} />
        </SheetContent>
      </Sheet>
    );
  return (
    <Popover>
      <PopoverTrigger asChild>{trigger(streak)}</PopoverTrigger>
      <PopoverContent align="end" className="flex w-[440px] flex-col gap-4 rounded-xl p-5">
        <StreakDetails streak={streak} />
      </PopoverContent>
    </Popover>
  );
}

/** Pill in the hub header with today's streak; opens the calendar and milestones. */
export function StreakPill() {
  const t = useT();
  return (
    <StreakPanel
      trigger={(streak) => (
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border bg-card pr-3 pl-2 font-semibold text-streak-ink hover:bg-muted"
          aria-label={t("streak.open", { count: streak.current })}
        >
          <Flame size={20} state={streak.current ? "lit" : "ember"} />
          <span className="tabular-nums">{streak.current}</span>
          <span className="ml-0.5 flex items-center gap-0.5 border-l pl-2 text-sm text-freeze-ink">
            <Snowflake size={14} strokeWidth={2} />
            {streak.freezes.have}
          </span>
        </button>
      )}
    />
  );
}

/** Bottom of the sidebar, above Settings. */
export function SidebarStreak() {
  const t = useT();
  const streak = useStreak().data;
  const settings = useStreakSettings();
  if (!streak || !settings.show) return null;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild>
        <Link to="/" aria-label={t("streak.count", { count: streak.current })}>
          <Flame size={18} state={streak.current ? "lit" : "ember"} />
          <span className="flex-1">
            <b className="tabular-nums">{streak.current}</b> {t("streak.unit", { count: streak.current })}
          </span>
          <span className="flex gap-0.5">
            {slots(streak.freezes.max).map(({ id, i }) => (
              <FreezeCrystal key={id} size={12} empty={i >= streak.freezes.have} />
            ))}
          </span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
