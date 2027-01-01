import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { useFormat } from "./format.ts";
import { BuildPanel } from "./motion.tsx";
import {
  dayOf,
  isActiveDay,
  level,
  monthStart,
  type Stats,
  timeOf,
  type Visit,
  type Window,
  weekday,
  yearOf,
  yearStart,
} from "./stats.ts";

/** Weeks shown for short ranges, so that a week still sits in its context. */
const SHORT_WEEKS = 27;

interface Props {
  stats: Stats;
  window: Window;
  picked: number;
  onPick: (day: number) => void;
}

function Cell({
  day,
  wave,
  stats,
  picked,
  onPick,
  children,
}: Omit<Props, "window"> & { day: number; wave: number; children?: ReactNode }) {
  const t = useT();
  const f = useFormat();
  const d = dayOf(stats, day);
  // Decided once: changing a cell's animation while the calendar builds up would start it over.
  const [ring] = useState(day === picked);
  const time = f.time(timeOf(d));
  const date = f.date(day, { dateStyle: "medium" });
  return (
    <button
      type="button"
      className="pg-cell"
      data-day={day}
      data-level={level(d)}
      data-ring={ring || undefined}
      style={{ "--w": wave } as CSSProperties}
      aria-pressed={day === picked}
      // One stop for the Tab key; the arrow keys move from day to day.
      tabIndex={day === picked ? 0 : -1}
      aria-label={t("progress.calendar.cell", { date, time })}
      onClick={() => onPick(day)}
    >
      {children}
    </button>
  );
}

/** One column per week from `from` to `to`, months above. With a `label` it is a full year. */
function Strip({
  from,
  to,
  label,
  ...cell
}: Omit<Props, "window"> & { from: number; to: number; label?: string }) {
  const f = useFormat();
  const lead = weekday(from);
  const weeks = Math.ceil((to - from + 1 + lead) / 7);
  const columns = label ? 53 : weeks;
  let shown = -1;
  return (
    <div className="pg-strip" style={{ gridTemplateColumns: `auto repeat(${columns}, minmax(0, 1fr))` }}>
      <span className="pg-axis font-semibold text-foreground">{label}</span>
      {Array.from({ length: 7 }, (_, r) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays
        <span key={r} className="pg-axis">
          {r % 2 === 0 && r < 6 ? f.date(4 + r, { weekday: "short" }) : ""}
        </span>
      ))}
      {Array.from({ length: weeks }, (_, c) => {
        const monday = from - lead + c * 7;
        const month = monthStart(Math.max(from, monday));
        const isNew = month !== shown && c < weeks - 2 && (c > 0 || from === month);
        shown = month;
        return (
          <div key={monday} className="contents">
            <span className="pg-month">{isNew && f.date(month, { month: "short" })}</span>
            {Array.from({ length: 7 }, (_, r) => {
              const day = monday + r;
              const outside = day < from || day > to || (label && day < (cell.stats.first ?? 0));
              return outside ? <span key={day} /> : <Cell key={day} day={day} wave={c + r * 0.7} {...cell} />;
            })}
          </div>
        );
      })}
    </div>
  );
}

function Strips({ window: w, ...cell }: Props) {
  const { today } = cell.stats;
  const recent = today - weekday(today) - (SHORT_WEEKS - 1) * 7;
  if (w.range === "12m") return <Strip from={w.from} to={today} {...cell} />;
  if (w.range !== "all" || w.from >= recent) return <Strip from={recent} to={today} {...cell} />;
  const years = Array.from({ length: yearOf(today) - yearOf(w.from) + 1 }, (_, i) => yearOf(today) - i);
  return (
    <div className="flex max-h-[330px] flex-col gap-1.5 overflow-auto pr-1 pb-1">
      {years.map((y) => (
        <Strip
          key={y}
          from={yearStart(y)}
          to={Math.min(today, yearStart(y + 1) - 1)}
          label={String(y)}
          {...cell}
        />
      ))}
    </div>
  );
}

/** Phones: one month at a time. */
function Month({ month, ...cell }: Omit<Props, "window"> & { month: number }) {
  const f = useFormat();
  const lead = weekday(month);
  const length = monthStart(month, 1) - month;
  return (
    <div className="pg-monthgrid">
      {Array.from({ length: 7 }, (_, r) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays
        <span key={r} className="pb-1 type-label text-muted-foreground">
          {f.date(4 + r, { weekday: "narrow" })}
        </span>
      ))}
      {Array.from({ length: lead }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: empty cells before the first
        <span key={`lead-${i}`} />
      ))}
      {Array.from({ length }, (_, i) => {
        const day = month + i;
        if (day > cell.stats.today)
          return (
            <span key={day} className="flex aspect-square items-center justify-center opacity-40">
              {i + 1}
            </span>
          );
        const wave = ((i + lead) % 7) * 2 + Math.floor((i + lead) / 7) * 4;
        return (
          <Cell key={day} day={day} wave={wave} {...cell}>
            {i + 1}
          </Cell>
        );
      })}
    </div>
  );
}

function Key() {
  const t = useT();
  return (
    <div className="flex items-center gap-1 type-small text-muted-foreground">
      <span className="mr-0.5">{t("progress.calendar.less")}</span>
      {[0, 1, 2, 3, 4].map((l) => (
        <span key={l} className="pg-swatch" data-level={l} />
      ))}
      <span className="ml-0.5">{t("progress.calendar.more")}</span>
    </div>
  );
}

const moves: Record<string, [week: number, month: number]> = {
  ArrowLeft: [-7, -1],
  ArrowRight: [7, 1],
  ArrowUp: [-1, -7],
  ArrowDown: [1, 7],
};

/** Every day with a lecture, a session or cards, shaded by learning time; the chosen day opens next to it. */
export function LearningCalendar(props: Props) {
  const t = useT();
  const f = useFormat();
  const isMobile = useIsMobile();
  const { stats, picked, onPick } = props;
  const [month, setMonth] = useState(() => monthStart(picked));

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = moves[e.key]?.[isMobile ? 1 : 0];
    if (!move || !(e.target as HTMLElement).dataset.day) return;
    const next = e.currentTarget.querySelector<HTMLElement>(`[data-day="${picked + move}"]`);
    e.preventDefault();
    if (!next) return;
    onPick(picked + move);
    next.focus();
  };

  const day = <DayPanel stats={stats} day={picked} />;
  if (isMobile)
    return (
      <BuildPanel className="px-4 py-3.5" aria-label={t("progress.calendar.title")}>
        <div className="-mr-2 flex items-center">
          <h2 className="flex-1 type-heading">{f.month(month)}</h2>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={t("progress.calendar.previous")}
            disabled={month <= monthStart(stats.first ?? stats.today)}
            onClick={() => setMonth(monthStart(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label={t("progress.calendar.next")}
            disabled={month >= monthStart(stats.today)}
            onClick={() => setMonth(monthStart(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the day buttons inside */}
        <div onKeyDown={onKeyDown}>
          <Month month={month} stats={stats} picked={picked} onPick={onPick} />
        </div>
        <Key />
        <div className="mt-3.5 border-t pt-3.5">{day}</div>
      </BuildPanel>
    );
  return (
    <BuildPanel
      className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px]"
      aria-label={t("progress.calendar.title")}
    >
      <div className="min-w-0 px-5 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="type-heading">{t("progress.calendar.title")}</h2>
          <span className="type-small text-muted-foreground">{t("progress.calendar.note")}</span>
        </div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the day buttons inside */}
        <div className="pt-2 pb-2.5" onKeyDown={onKeyDown}>
          <Strips {...props} />
        </div>
        <Key />
      </div>
      <div className="px-5 py-4 max-lg:border-t lg:border-l">{day}</div>
    </BuildPanel>
  );
}

function DayPanel({ stats, day }: { stats: Stats; day: number }) {
  const t = useT();
  const f = useFormat();
  const d = dayOf(stats, day);
  const head =
    day === stats.today
      ? t("progress.today")
      : day === stats.today - 1
        ? t("progress.yesterday")
        : f.date(day, { year: "numeric" });
  const visit = (v: Visit, title: string) => (
    <li key={v.id}>
      <Link
        to="/sessions/$sessionId"
        params={{ sessionId: v.id }}
        className="font-semibold underline-offset-4 hover:underline"
      >
        {title}
      </Link>
      <span className="type-small text-muted-foreground">
        {[
          v.module,
          f.time(v.ms),
          v.concepts.length > 0 && t("progress.day.newConcepts", { count: v.concepts.length }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      {v.concepts.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {v.concepts.map((c) => (
            <Link
              key={c.id}
              to="/concepts"
              search={{ tab: "list", id: c.id }}
              className="pg-chip rounded-sm bg-concept-soft px-2 py-0.5 type-small font-medium text-concept"
            >
              {c.name}
            </Link>
          ))}
        </span>
      )}
    </li>
  );
  return (
    // The key replays the short entrance for each day.
    <div key={day} className="pg-day flex flex-col gap-3" aria-live="polite" data-testid="progress-day">
      <div className="flex flex-col">
        <span className="type-small text-muted-foreground">{head}</span>
        <h3 className="type-heading">{f.long(day)}</h3>
        {isActiveDay(d) && (
          <span className="type-small text-muted-foreground">
            {t("progress.day.time", { time: f.time(timeOf(d)) })}
          </span>
        )}
      </div>
      {isActiveDay(d) ? (
        <ul className="flex flex-col [&>li]:flex [&>li]:flex-col [&>li]:gap-1 [&>li]:border-t [&>li]:py-2.5">
          {d.lectures.map((v) => visit(v, t("progress.day.lecture", { title: v.title })))}
          {d.sessions.map((v) => visit(v, t("progress.day.session", { title: v.title })))}
          {d.reviews > 0 && (
            <li>
              <span className="font-semibold">{t("progress.day.cards", { count: d.reviews })}</span>
              <span className="type-small text-muted-foreground">
                {[
                  t("progress.day.cardsNote", { remembered: d.reviews - d.forgot, forgot: d.forgot }),
                  d.concepts.size > 0 && t("progress.day.concepts", { count: d.concepts.size }),
                  d.cardMs > 0 && f.time(d.cardMs),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </li>
          )}
        </ul>
      ) : (
        <p className="type-small text-muted-foreground">{t("progress.day.none")}</p>
      )}
    </div>
  );
}
