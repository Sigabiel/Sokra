import { Link } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";
import { ChartPanel, LegendItem } from "./ChartPanel.tsx";
import { useFormat } from "./format.ts";
import { GOAL_COLOR, goalLabel } from "./goals.ts";
import { useDrawing } from "./motion.tsx";
import { GOALS, type Goal, recall, recallSeries, type Stats, type Window } from "./stats.ts";
import { useTip } from "./Tip.tsx";

type Series = ReturnType<typeof recallSeries>;

/** Exams the chart covers; without exam concepts they would explain nothing. */
const examsIn = (data: Series, goals: Goal[], stats: Stats) =>
  goals.includes("until_exam")
    ? stats.exams.filter((e) => e.day > (data[0]?.day ?? 0) && e.day < (data.at(-1)?.day ?? 0))
    : [];

/** One line per learning goal up to today, then dashed as it fades without further reviews. */
function Curves({ data, goals, stats }: { data: Series; goals: Goal[]; stats: Stats }) {
  const t = useT();
  const f = useFormat();
  const tip = useTip();
  const clip = useId().replace(/:/g, "");
  const isMobile = useIsMobile();
  const drawn = useDrawing(1900, 150);
  const [hover, setHover] = useState<number | null>(null);
  const W = isMobile ? 326 : 700;
  const H = isMobile ? 210 : 290;
  const L = 40;
  const R = 48;
  const T = 26;
  const B = 22;
  const n = data.length - 1;
  const from = data[0]?.day ?? 0;
  const to = data[n]?.day ?? 1;
  const x = (day: number) => L + ((day - from) * (W - L - R)) / (to - from);
  const lowest = Math.min(1, ...data.flatMap((d) => goals.map((goal) => d.recall[goal] ?? 1)));
  // Memory fades slowly, so the axis starts as high as the data allows.
  const floor = Math.min(0.75, Math.floor((lowest - 0.02) * 4) / 4);
  const step = floor >= 0.75 ? 0.05 : floor >= 0.5 ? 0.1 : 0.25;
  const y = (v: number) => T + ((1 - v) / (1 - floor)) * (H - T - B);
  const grid = Array.from({ length: Math.round((1 - floor) / step) + 1 }, (_, i) => floor + i * step);
  const path = (goal: Goal, part: Series) => {
    const points = part.flatMap((d) => {
      const v = d.recall[goal];
      return v === null ? [] : [`${x(d.day).toFixed(1)} ${y(v).toFixed(1)}`];
    });
    return points.length > 1 ? `M${points.join("L")}` : "";
  };
  const past = data.filter((d) => d.day <= stats.today);
  const ahead = data.filter((d) => d.day >= stats.today);
  const exams = examsIn(data, goals, stats);
  const ticks = [0, 1, 2, 3].map((k) => Math.round(from + (k * (to - from)) / 3));

  const at = drawn * n;
  const left = data[Math.floor(at)];
  const right = data[Math.min(n, Math.floor(at) + 1)];
  const penX = L + drawn * (W - L - R);
  // The labels at the pens keep 14 px apart, from the top down.
  let above = Number.NEGATIVE_INFINITY;
  const pens = goals
    .flatMap((goal) => {
      const a = left?.recall[goal] ?? null;
      const b = right?.recall[goal] ?? null;
      return a === null || b === null ? [] : [{ goal, value: a + (b - a) * (at - Math.floor(at)) }];
    })
    .sort((a, b) => b.value - a.value)
    .map((p) => {
      above = Math.max(y(p.value) + 4, above + 14);
      return { ...p, label: above };
    });

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pg-plot block h-auto w-full overflow-visible"
        role="img"
        aria-label={t("progress.memory.aria", {
          list: goals
            .map((goal) => `${t(goalLabel(goal))} ${f.percent(past.at(-1)?.recall[goal] ?? 0)}`)
            .join(", "),
        })}
      >
        <defs>
          <clipPath id={clip}>
            <rect x={0} y={0} width={drawn === 1 ? W : penX} height={H} />
          </clipPath>
        </defs>
        {grid.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end">
              {f.percent(v)}
            </text>
          </g>
        ))}
        {ticks.map((day) => (
          <text key={day} x={x(day)} y={H - 4} textAnchor="middle">
            {to - from > 366 ? f.date(day, { month: "short", year: "2-digit" }) : f.short(day)}
          </text>
        ))}
        {exams.map((e) => (
          <line
            key={e.module}
            x1={x(e.day)}
            x2={x(e.day)}
            y1={T}
            y2={H - B}
            stroke={GOAL_COLOR.until_exam}
            strokeDasharray="2 3"
          />
        ))}
        <line x1={x(stats.today)} x2={x(stats.today)} y1={T} y2={H - B} stroke="var(--line-strong)" />
        <text x={x(stats.today)} y={T - 8} textAnchor="middle">
          {t("progress.memory.today")}
        </text>
        <g clipPath={`url(#${clip})`} fill="none" strokeWidth={2} strokeLinejoin="round">
          {goals.map((goal) => (
            <g key={goal} stroke={GOAL_COLOR[goal]}>
              <path d={path(goal, past)} />
              <path d={path(goal, ahead)} strokeDasharray="5 4" />
            </g>
          ))}
        </g>
        {hover !== null && (
          <line
            x1={x(data[hover]?.day ?? from)}
            x2={x(data[hover]?.day ?? from)}
            y1={T}
            y2={H - B}
            stroke="var(--ink-muted)"
          />
        )}
        {pens.map((p) => (
          <g key={p.goal}>
            <circle
              cx={penX}
              cy={y(p.value)}
              r={4.5}
              fill={GOAL_COLOR[p.goal]}
              stroke="var(--surface-raised)"
              strokeWidth={2}
            />
            <text className="pg-strong" x={penX + 10} y={p.label}>
              {f.percent(p.value)}
            </text>
          </g>
        ))}
        <rect
          x={L}
          y={T}
          width={W - L - R}
          height={H - T - B}
          fill="transparent"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const i = Math.max(0, Math.min(n, Math.round(((e.clientX - box.left) / box.width) * n)));
            const d = data[i];
            if (!d) return;
            const near = exams.find((x) => Math.abs(x.day - d.day) <= (to - from) / n);
            setHover(i);
            tip.show(
              {
                title: near
                  ? t("progress.memory.examOf", { module: near.module })
                  : f.date(d.day, { month: "long", day: "numeric", year: "numeric" }),
                rows: goals.flatMap((goal) => {
                  const v = d.recall[goal];
                  return v === null
                    ? []
                    : [{ color: GOAL_COLOR[goal], label: t(goalLabel(goal)), value: f.percent(v) }];
                }),
              },
              e,
            );
          }}
          onPointerLeave={() => {
            setHover(null);
            tip.hide();
          }}
        />
      </svg>
      {tip.node}
    </>
  );
}

/** Each goal with how much of it is still there today; the chosen one lists its concepts, weakest first. */
function Goals({ stats }: { stats: Stats }) {
  const t = useT();
  const f = useFormat();
  const groups = GOALS.flatMap((goal) => {
    const all = stats.concepts.filter((c) => c.goal === goal);
    if (all.length === 0) return [];
    const known = all
      .flatMap((c) => {
        const value = recall(stats, c, stats.today);
        return value === null ? [] : [{ id: c.id, name: c.name, value }];
      })
      .sort((a, b) => a.value - b.value);
    const sum = known.reduce((s, c) => s + c.value, 0);
    return [{ goal, total: all.length, learned: all.filter((c) => c.learned !== null).length, known, sum }];
  });
  const [chosen, setChosen] = useState<Goal>("until_exam");
  // The exam first, because those concepts are meant to fade; else whatever has an estimate.
  const open =
    groups.find((g) => g.goal === chosen && g.known.length) ?? groups.find((g) => g.known.length) ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        {groups.map((g) => (
          <button
            key={g.goal}
            type="button"
            disabled={g.known.length === 0}
            aria-pressed={g === open}
            onClick={() => setChosen(g.goal)}
            className={cn(
              "flex flex-col rounded-md border px-3 py-2 text-left",
              g === open ? "border-line-strong bg-muted" : "enabled:hover:bg-muted",
            )}
          >
            <span className="flex w-full items-center gap-2">
              <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: GOAL_COLOR[g.goal] }} />
              <span className="flex-1 font-semibold">{t(goalLabel(g.goal))}</span>
              {g.known.length > 0 && (
                <span className="font-semibold tabular-nums">{f.percent(g.sum / g.known.length)}</span>
              )}
            </span>
            <span className="type-small text-muted-foreground">
              {g.known.length > 0
                ? t("progress.memory.known", {
                    known: Math.round(g.sum),
                    total: g.known.length,
                    learned: g.learned,
                  })
                : t("progress.memory.noCards", { count: g.total })}
            </span>
          </button>
        ))}
      </div>
      {open && (
        <div>
          <h3 className="mb-1 type-label text-muted-foreground">{t("progress.memory.list")}</h3>
          <ul className="max-h-44 overflow-y-auto pr-1" data-testid="progress-fading">
            {open.known.map((c) => (
              <li key={c.id}>
                <Link
                  to="/concepts"
                  search={{ tab: "list", id: c.id }}
                  className="flex items-center gap-3 py-1 type-small hover:underline max-md:py-2"
                >
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span aria-hidden className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-border">
                    <i
                      className="block h-full rounded-full"
                      style={{ width: `${c.value * 100}%`, background: GOAL_COLOR[open.goal] }}
                    />
                  </span>
                  <span className="w-10 text-right tabular-nums">{f.percent(c.value)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** How much the learner still knows, by learning goal: exam concepts fade once their cards retire. */
export function Memory({ stats, window: w }: { stats: Stats; window: Window }) {
  const t = useT();
  const f = useFormat();
  const data = useMemo(() => recallSeries(stats, w), [stats, w]);
  const goals = GOALS.filter((goal) => data.some((d) => d.recall[goal] !== null));
  const every = Math.ceil(data.length / 30);
  if (!stats.concepts.length) return null;
  return (
    <ChartPanel
      title={t("progress.memory.title")}
      note={
        goals.length > 0 && (
          <>
            <span className="basis-full">{t("progress.memory.note")}</span>
            {goals.map((goal) => (
              <LegendItem key={goal} color={GOAL_COLOR[goal]}>
                {t(goalLabel(goal))}
              </LegendItem>
            ))}
            {examsIn(data, goals, stats).length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <i className="h-3 border-l-2 border-dotted border-streak" />
                {t("progress.memory.exam")}
              </span>
            )}
          </>
        )
      }
      chart={
        goals.length > 0 ? (
          <Curves data={data} goals={goals} stats={stats} />
        ) : (
          <p className="py-3 text-muted-foreground">{t("progress.memory.none")}</p>
        )
      }
      table={{
        head: [t("progress.day"), ...goals.map((goal) => t(goalLabel(goal)))],
        rows: data
          .filter((d, i) => i % every === 0 || d.day === stats.today)
          .reverse()
          .map((d) => ({
            key: d.day,
            cells: [
              f.date(d.day, { month: "short", day: "numeric", year: "numeric" }),
              ...goals.map((goal) => {
                const v = d.recall[goal];
                return v === null ? "–" : f.percent(v);
              }),
            ],
          })),
      }}
      aside={<Goals stats={stats} />}
    />
  );
}
