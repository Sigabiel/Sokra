import type { ForecastDay } from "@sokra/shared";
import { useId, useRef, useState } from "react";
import { useLocaleSettings, useT } from "@/i18n/LocaleProvider.tsx";

const W = 680;
const H = 240;
const L = 34;
const R = 112;
const T = 12;
const B = 28;

type Point = [number, number];

/**
 * Monotone cubic interpolation (Fritsch–Carlson): smooth, and never overshoots past a peak or below
 * zero, so the curve never shows more (or fewer) cards than any day has.
 */
export function smoothPath(pts: Point[], move = true): string {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => v.toFixed(1);
  let path = `${move ? "M" : "L"}${f(pts[0]?.[0] ?? 0)} ${f(pts[0]?.[1] ?? 0)}`;
  if (n === 1) return path;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i] as Point;
    const [x1, y1] = pts[i + 1] as Point;
    d.push((y1 - y0) / (x1 - x0));
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0] ?? 0;
  m[n - 1] = d[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) {
    const a = d[i - 1] ?? 0;
    const b = d[i] ?? 0;
    if (a * b > 0) {
      const h0 = (pts[i]?.[0] ?? 0) - (pts[i - 1]?.[0] ?? 0);
      const h1 = (pts[i + 1]?.[0] ?? 0) - (pts[i]?.[0] ?? 0);
      const w1 = 2 * h1 + h0;
      const w2 = h1 + 2 * h0;
      m[i] = (w1 + w2) / (w1 / a + w2 / b);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i] as Point;
    const [x1, y1] = pts[i + 1] as Point;
    const h = (x1 - x0) / 3;
    path += `C${f(x0 + h)} ${f(y0 + (m[i] ?? 0) * h)} ${f(x1 - h)} ${f(y1 - (m[i + 1] ?? 0) * h)} ${f(x1)} ${f(y1)}`;
  }
  return path;
}

/** A round step for the y axis that fits `max` in about five lines. */
function axisMax(max: number): { top: number; step: number } {
  const raw = Math.max(5, max) / 5;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((s) => s >= raw) ?? Math.ceil(raw / 100) * 100;
  return { top: Math.ceil(Math.max(5, max) / step) * step, step };
}

/**
 * Due cards for the next 14 days with and without a lecture (mockup Lecture.html?s=limit): the
 * dashed line without it, the solid line with it, the band between them, the daily goal as a
 * straight line with the area above it tinted. Hover shows a day with both values and the difference.
 */
export function ForecastChart({ days, goal }: { days: ForecastDay[]; goal: number }) {
  const t = useT();
  const { locale } = useLocaleSettings();
  const clip = useId().replace(/:/g, "");
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const n = days.length - 1;
  const { top, step } = axisMax(Math.max(goal, ...days.map((d) => d.with)) * 1.1);
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, n);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const without = days.map((d, i): Point => [x(i), y(d.without)]);
  const withL = days.map((d, i): Point => [x(i), y(d.with)]);
  const band = `${smoothPath(withL)}${smoothPath([...without].reverse(), false)}Z`;
  const label = (i: number) => {
    if (i === 0) return t("lecture.forecast.tomorrow");
    const date = new Date(`${days[i]?.date ?? ""}T12:00:00`);
    return date.toLocaleDateString(locale, { weekday: "short", day: "numeric" });
  };
  const grid: number[] = [];
  for (let v = 0; v <= top; v += step) grid.push(v);
  const first = days[0];
  const last = days[n];
  const shown = hover !== null ? days[hover] : undefined;

  const onMove = (e: React.PointerEvent) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((e.clientX - rect.left) * W) / rect.width;
    setHover(Math.max(0, Math.min(n, Math.round((px - L) / ((W - L - R) / Math.max(1, n))))));
  };
  const scale = () => (svg.current?.getBoundingClientRect().width ?? W) / W;

  return (
    <div className="flex flex-col gap-3" data-testid="forecast">
      <div className="flex flex-wrap gap-x-4 gap-y-1 type-small text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block w-4 border-t-2 border-primary" />
          {t("lecture.forecast.with")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block w-4 border-t-2 border-dashed border-line-strong" />
          {t("lecture.forecast.without")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-[3px] bg-accent" />
          {t("lecture.forecast.added")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block w-4 border-t-[1.5px] border-rate-again" />
          {t("lecture.forecast.goal", { goal })}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-[3px] bg-diff-remove" />
          {t("lecture.forecast.above")}
        </span>
        <button
          type="button"
          className="ml-auto text-primary underline-offset-4 hover:underline"
          onClick={() => setTable((v) => !v)}
        >
          {table ? t("lecture.forecast.showChart") : t("lecture.forecast.showTable")}
        </button>
      </div>
      {table ? (
        <table className="w-full type-small tabular-nums" data-testid="forecast-table">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 text-left font-normal">{t("lecture.forecast.day")}</th>
              <th className="py-1 text-right font-normal">{t("lecture.forecast.without")}</th>
              <th className="py-1 text-right font-normal">{t("lecture.forecast.with")}</th>
              <th className="py-1 text-right font-normal">{t("lecture.forecast.fromLecture")}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={d.date} className="border-t">
                <td className="py-1">{label(i)}</td>
                <td className="py-1 text-right">{d.without}</td>
                <td className="py-1 text-right">{d.with}</td>
                <td className="py-1 text-right text-muted-foreground">+{d.with - d.without}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div ref={box} className="relative">
          <svg
            ref={svg}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={t("lecture.forecast.aria")}
            className="block h-auto w-full overflow-visible"
          >
            <defs>
              <clipPath id={`${clip}-1`}>
                <rect className="fc-wipe" x={L - 6} y={0} width={W - L - R + 12} height={H} />
              </clipPath>
              <clipPath id={`${clip}-2`}>
                <rect className="fc-wipe fc-w2" x={L - 6} y={0} width={W - L - R + 12} height={H} />
              </clipPath>
            </defs>
            {goal < top && (
              <rect
                className="fc-over"
                x={L}
                y={T}
                width={W - L - R}
                height={y(goal) - T}
                fill="var(--diff-remove)"
              />
            )}
            {grid.map((v) => (
              <g key={v}>
                <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeWidth={1} />
                <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize={11} fill="var(--ink-muted)">
                  {v}
                </text>
              </g>
            ))}
            {days.map((d, i) =>
              i % 2 ? null : (
                <text
                  key={d.date}
                  x={x(i)}
                  y={H - 8}
                  textAnchor="middle"
                  fontSize={11}
                  fill="var(--ink-muted)"
                >
                  {label(i)}
                </text>
              ),
            )}
            <line
              className="fc-goal"
              x1={L}
              x2={W - R}
              y1={y(goal)}
              y2={y(goal)}
              stroke="var(--rate-again)"
              strokeWidth={1.5}
            />
            <path
              className="fc-band"
              d={band}
              fill="var(--accent-soft)"
              opacity={0.8}
              clipPath={`url(#${clip}-2)`}
            />
            <path
              d={smoothPath(without)}
              fill="none"
              stroke="var(--line-strong)"
              strokeWidth={2}
              strokeDasharray="5 4"
              strokeLinejoin="round"
              clipPath={`url(#${clip}-1)`}
            />
            <path
              d={smoothPath(withL)}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeLinejoin="round"
              clipPath={`url(#${clip}-2)`}
            />
            {first && (
              <>
                <circle
                  className="fc-pop"
                  cx={x(0)}
                  cy={y(first.with)}
                  r={4.5}
                  fill="var(--accent)"
                  stroke="var(--surface-raised)"
                  strokeWidth={2}
                />
                <text
                  className="fc-label"
                  x={x(0) + 10}
                  y={y(first.with) - 6}
                  fontSize={12}
                  fontWeight={600}
                  fill="var(--ink)"
                >
                  {first.with}
                </text>
              </>
            )}
            {last && (
              <>
                <text
                  className="fc-label fc-l2"
                  x={x(n) + 8}
                  y={y(last.with) - 4}
                  fontSize={12}
                  fill="var(--ink)"
                >
                  {t("lecture.forecast.with")}
                </text>
                <text
                  className="fc-label fc-l1"
                  x={x(n) + 8}
                  y={y(last.without) + 12}
                  fontSize={12}
                  fill="var(--ink-muted)"
                >
                  {t("lecture.forecast.withoutShort")}
                </text>
              </>
            )}
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--ink-muted)" strokeWidth={1} />
            )}
            <rect
              x={L}
              y={T}
              width={W - L - R}
              height={H - T - B}
              fill="transparent"
              data-testid="forecast-hit"
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
            />
          </svg>
          {shown && hover !== null && (
            <div
              role="status"
              className="pointer-events-none absolute top-0 min-w-40 rounded-md border bg-card px-2.5 py-2 type-small shadow-md"
              style={{ left: Math.min(x(hover) * scale() + 12, (box.current?.clientWidth ?? W) - 170) }}
              data-testid="forecast-tip"
            >
              <div className="mb-1 text-muted-foreground">{label(hover)}</div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <i className="inline-block w-4 border-t-2 border-primary" />
                  {t("lecture.forecast.withShort")}
                </span>
                <b className="font-semibold tabular-nums">{shown.with}</b>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <i className="inline-block w-4 border-t-2 border-dashed border-line-strong" />
                  {t("lecture.forecast.withoutShort")}
                </span>
                <b className="font-semibold tabular-nums">{shown.without}</b>
              </div>
              <div className="flex items-center justify-between gap-2 text-muted-foreground">
                <span>{t("lecture.forecast.fromLecture")}</span>
                <span className="tabular-nums">+{shown.with - shown.without}</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
