import type { UsageGroup, UsageSummary } from "@sokra/shared";
import { useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { useFormat } from "./format.ts";

/** Fixed series order and colors (chart-1…3 in the design tokens), so a group keeps its color. */
export const SERIES: { group: UsageGroup; color: string; className: string }[] = [
  { group: "voice", color: "var(--chart-1)", className: "bg-chart-1" },
  { group: "text", color: "var(--chart-2)", className: "bg-chart-2" },
  { group: "ingestion", color: "var(--chart-3)", className: "bg-chart-3" },
];

const HEIGHT = 200;
const PAD = { top: 8, right: 0, bottom: 24, left: 64 };
const GAP = 2; // surface gap between stacked segments
const RADIUS = 4; // rounded data end

/** A "nice" axis maximum and step: 1, 2 or 5 times a power of ten. */
function niceScale(max: number) {
  if (max <= 0) return { top: 1, step: 0.25 };
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  return { top: Math.ceil(max / step) * step, step };
}

/** Rectangle with only the top corners rounded (the end of the bar), as an SVG path. */
function topRounded(x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

export function CostChart({ days }: { days: UsageSummary["perDay"] }) {
  const t = useT();
  const fmt = useFormat();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const totals = days.map((d) => d.voice + d.text + d.ingestion);
  const { top, step } = niceScale(Math.max(0, ...totals));
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const slot = days.length ? plotW / days.length : plotW;
  const barW = Math.max(2, Math.min(24, slot * 0.6));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  // About one date label per 70 px, at most six.
  const labelEvery = Math.ceil(days.length / Math.max(2, Math.min(6, Math.floor(plotW / 70))));
  const hovered = hover === null ? null : days[hover];

  return (
    <div ref={ref} className="relative">
      <svg width={width} height={HEIGHT} role="img" aria-label={t("settings.usage.chartLabel")}>
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--line)"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={y(v)}
              dy="0.32em"
              textAnchor="end"
              className="fill-muted-foreground type-mono"
            >
              {fmt.usd(v)}
            </text>
          </g>
        ))}
        {days.map((day, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2;
          let base = 0;
          const segments = SERIES.filter((s) => day[s.group] > 0);
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: hover only adds a tooltip; the table below has the same data
            <g key={day.date} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={PAD.left + i * slot} y={PAD.top} width={slot} height={plotH} fill="transparent" />
              {segments.map((s, j) => {
                const value = day[s.group];
                const y0 = y(base);
                base += value;
                const y1 = y(base);
                const isTop = j === segments.length - 1;
                const h = Math.max(1, y0 - y1 - (j > 0 ? GAP : 0));
                return isTop ? (
                  <path key={s.group} d={topRounded(x, y1, barW, h, RADIUS)} fill={s.color} />
                ) : (
                  <rect
                    key={s.group}
                    x={x}
                    y={y0 - h - (j > 0 ? GAP : 0)}
                    width={barW}
                    height={h}
                    fill={s.color}
                  />
                );
              })}
              {i % labelEvery === 0 && (
                <text
                  x={x + barW / 2}
                  y={HEIGHT - 6}
                  textAnchor="middle"
                  className="fill-muted-foreground type-small"
                >
                  {fmt.date(day.date, { month: "short", day: "numeric" })}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hovered && hover !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 flex min-w-40 flex-col gap-1 rounded-md border bg-popover p-2.5 shadow-card type-small"
          style={{
            left: Math.min(PAD.left + hover * slot + slot / 2 + 8, width - 180),
            top: PAD.top,
          }}
        >
          <span className="type-label">
            {fmt.date(hovered.date, { weekday: "short", month: "short", day: "numeric" })}
          </span>
          {SERIES.map((s) => (
            <span key={s.group} className="flex items-center gap-2">
              <span aria-hidden className={`size-2 rounded-xs ${s.className}`} />
              <span className="flex-1">{t(`group.${s.group}`)}</span>
              <span className="type-mono">{fmt.usd(hovered[s.group])}</span>
            </span>
          ))}
          <span className="border-t pt-1 text-muted-foreground">
            {t("settings.usage.dayTotal", { amount: fmt.usd(totals[hover] ?? 0) })}
          </span>
        </div>
      )}
    </div>
  );
}
