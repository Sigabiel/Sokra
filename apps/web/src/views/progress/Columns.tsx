import type { CSSProperties } from "react";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ChartPanel, LegendItem } from "./ChartPanel.tsx";
import { type Format, useFormat } from "./format.ts";
import { GOAL_COLOR, goalLabel } from "./goals.ts";
import { axis, type Bucket, buckets, GOALS, type Stats, totals, type Window } from "./stats.ts";
import { useTip } from "./Tip.tsx";

const CARD_STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
const DAY_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120];
const MONTH_MINUTES = [15, 30, 60, 120, 300, 600, 1200, 3000];
const T = 14;
const B = 22;

interface Series {
  name: string;
  color: string;
  value: (b: Bucket) => number;
}

/** The label under a bucket; empty for the ones in between. */
function tickOf(w: Window, days: number, count: number, i: number, f: Format): string {
  if (w.monthly) {
    if (count <= 12) return f.date(days, { month: "short" });
    const month = new Date(days * 86_400_000).getUTCMonth();
    if (month === 0) return f.date(days, { year: "numeric" });
    return month % 3 === 0 && count <= 24 ? f.date(days, { month: "short" }) : "";
  }
  if (count === 7) return f.date(days, { weekday: "short" });
  // One label a week, counted back from today; the very first one would stick out to the left.
  return (count - 1 - i) % (count > 45 ? 14 : 7) === 0 && i > 0 ? f.short(days) : "";
}

/** Stacked columns, one per day or month. */
function Columns({
  data,
  window: w,
  series,
  format,
  axisLabel,
  steps,
  goal = 0,
  goalLabel,
  extra,
  label,
}: {
  data: Bucket[];
  window: Window;
  series: Series[];
  format: (value: number) => string;
  axisLabel: (value: number) => string;
  steps: readonly number[];
  goal?: number;
  goalLabel?: string;
  /** Last lines of the tooltip. */
  extra: (b: Bucket) => { label: string; value: string }[];
  label: string;
}) {
  const f = useFormat();
  const tip = useTip();
  const isMobile = useIsMobile();
  const W = isMobile ? 326 : 545;
  const H = isMobile ? 190 : 216;
  const L = 46;
  const R = goal ? 48 : 4;
  const sums = data.map((b) => series.reduce((n, s) => n + s.value(b), 0));
  const max = Math.max(...sums);
  const peak = max > 0 ? sums.indexOf(max) : -1;
  const { step, top } = axis(Math.max(goal, max), steps);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const slot = (W - L - R) / data.length;
  const width = Math.min(24, Math.max(3, slot - (data.length > 12 ? 4 : 10)));
  const grid = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pg-plot block h-auto w-full overflow-visible"
        role="img"
        aria-label={label}
      >
        {grid.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end">
              {axisLabel(v)}
            </text>
          </g>
        ))}
        {data.map((b, i) => {
          const center = L + slot * (i + 0.5);
          const left = center - width / 2;
          const total = sums[i] ?? 0;
          const parts = series.filter((s) => s.value(b) > 0);
          let base = 0;
          return (
            <g key={b.day} className="pg-bar">
              {parts.map((s, j) => {
                const value = s.value(b);
                const last = j === parts.length - 1;
                // A gap in the surface color between the stacked parts.
                const y0 = y(base) - (base ? 2 : 0);
                const height = Math.max(1, y0 - y(base + value));
                const y1 = y0 - height;
                base += value;
                const r = last ? Math.min(4, height, width / 2) : 0;
                return (
                  <path
                    key={s.name}
                    className="pg-col"
                    data-last={last || undefined}
                    data-goal={(last && goal > 0 && total >= goal) || undefined}
                    style={{ "--i": (i * 24) / data.length, "--j": j } as CSSProperties}
                    d={`M${left} ${y0}V${y1 + r}Q${left} ${y1} ${left + r} ${y1}H${left + width - r}Q${left + width} ${y1} ${left + width} ${y1 + r}V${y0}Z`}
                    fill={s.color}
                  />
                );
              })}
              {i === peak && (
                <text
                  className="pg-peak pg-strong"
                  x={Math.min(W - 24, center)}
                  y={y(total) - 5}
                  textAnchor="middle"
                >
                  {format(total)}
                </text>
              )}
              <text x={center} y={H - 4} textAnchor="middle">
                {tickOf(w, b.day, data.length, i, f)}
              </text>
              <rect
                x={L + slot * i}
                y={T}
                width={slot}
                height={H - T - B}
                fill="transparent"
                onPointerMove={(e) =>
                  tip.show(
                    {
                      title: w.monthly ? f.month(b.day) : f.long(b.day),
                      rows: [
                        ...series.map((s) => ({
                          color: s.color,
                          label: s.name,
                          value: format(s.value(b)),
                        })),
                        ...extra(b),
                      ],
                    },
                    e,
                  )
                }
                onPointerLeave={tip.hide}
              />
            </g>
          );
        })}
        {goal > 0 && (
          <g pointerEvents="none">
            <line
              className="pg-goal"
              x1={L}
              x2={W - R}
              y1={y(goal)}
              y2={y(goal)}
              stroke="var(--ink-muted)"
              strokeWidth={1.5}
              strokeDasharray="6 4"
            />
            <text className="pg-peak" x={W - R + 6} y={y(goal) + 4}>
              {goalLabel}
            </text>
          </g>
        )}
      </svg>
      {tip.node}
    </>
  );
}

const bucketName = (w: Window, f: Format, b: Bucket) =>
  w.monthly ? f.month(b.day) : f.date(b.day, { weekday: "short", month: "short", day: "numeric" });

export function CardsChart({ stats, window: w }: { stats: Stats; window: Window }) {
  const t = useT();
  const f = useFormat();
  const data = buckets(stats, w);
  const sum = totals(stats, w);
  const studied = [...stats.days].filter(([d, x]) => d >= w.from && d <= w.to && x.reviews > 0).length;
  // Every goal there is in this range; the colors stay with the goal.
  const series: Series[] = GOALS.filter((goal) => data.some((b) => b.byGoal[goal] > 0)).map((goal) => ({
    name: t(goalLabel(goal)),
    color: GOAL_COLOR[goal],
    value: (b) => b.byGoal[goal],
  }));
  const title = t(w.monthly ? "progress.chart.cardsMonth" : "progress.chart.cardsDay");
  return (
    <ChartPanel
      title={title}
      note={
        <>
          {series.map((s) => (
            <LegendItem key={s.name} color={s.color}>
              {s.name}
            </LegendItem>
          ))}
          <span className="basis-full">
            {sum.remembered === null
              ? t("progress.chart.empty")
              : t("progress.chart.average", {
                  percent: f.percent(sum.remembered),
                  count: Math.round(sum.reviews / Math.max(1, studied)),
                })}
          </span>
        </>
      }
      chart={
        <Columns
          data={data}
          window={w}
          label={title}
          series={series}
          format={f.number}
          axisLabel={f.number}
          steps={CARD_STEPS}
          goal={w.monthly ? 0 : stats.goal}
          goalLabel={t("progress.chart.goal", { goal: stats.goal })}
          extra={(b) => [
            { label: t("progress.total"), value: f.number(b.reviews) },
            { label: t("progress.series.forgot"), value: f.number(b.forgot) },
          ]}
        />
      }
      table={{
        head: [
          t(w.monthly ? "progress.month" : "progress.day"),
          ...series.map((s) => s.name),
          t("progress.total"),
          t("progress.series.forgot"),
        ],
        rows: [...data].reverse().map((b) => ({
          key: b.day,
          cells: [
            bucketName(w, f, b),
            ...series.map((s) => f.number(s.value(b))),
            f.number(b.reviews),
            f.number(b.forgot),
          ],
        })),
      }}
    />
  );
}

export function TimeChart({ stats, window: w }: { stats: Stats; window: Window }) {
  const t = useT();
  const f = useFormat();
  const data = buckets(stats, w);
  const MIN = 60_000;
  const series: Series[] = [
    { name: t("progress.series.cards"), color: "var(--chart-1)", value: (b) => b.cardMs / MIN },
    { name: t("progress.series.lectures"), color: "var(--chart-2)", value: (b) => b.lectureMs / MIN },
    { name: t("progress.series.sessions"), color: "var(--chart-3)", value: (b) => b.sessionMs / MIN },
  ];
  const time = (minutes: number) => f.time(minutes * MIN);
  const total = (b: Bucket) => time(series.reduce((n, s) => n + s.value(b), 0));
  const title = t(w.monthly ? "progress.chart.timeMonth" : "progress.chart.timeDay");
  return (
    <ChartPanel
      title={title}
      note={series.map((s) => (
        <LegendItem key={s.name} color={s.color}>
          {s.name}
        </LegendItem>
      ))}
      chart={
        <Columns
          data={data}
          window={w}
          label={title}
          series={series}
          format={time}
          axisLabel={(v) =>
            v >= 60 && v % 60 === 0 ? t("progress.hours", { hours: v / 60 }) : v === 0 ? "0" : time(v)
          }
          steps={w.monthly ? MONTH_MINUTES : DAY_MINUTES}
          extra={(b) => [{ label: t("progress.total"), value: total(b) }]}
        />
      }
      table={{
        head: [
          t(w.monthly ? "progress.month" : "progress.day"),
          ...series.map((s) => s.name),
          t("progress.total"),
        ],
        rows: [...data].reverse().map((b) => ({
          key: b.day,
          cells: [bucketName(w, f, b), ...series.map((s) => time(s.value(b))), total(b)],
        })),
      }}
    />
  );
}
