import { useId, useMemo, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ChartPanel } from "./ChartPanel.tsx";
import { useFormat } from "./format.ts";
import { useDrawing } from "./motion.tsx";
import { axis, growth, type Stats, type Window } from "./stats.ts";
import { useTip } from "./Tip.tsx";

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
const ADDED = "color-mix(in srgb, var(--concept) 45%, var(--surface-raised))";
const LEARNED = "var(--concept)";

type Series = ReturnType<typeof growth>;

/** Two lines: concepts in the learner's cards, and learned ones. They draw themselves, their numbers count along. */
function Lines({ data }: { data: Series }) {
  const t = useT();
  const f = useFormat();
  const tip = useTip();
  const clip = useId().replace(/:/g, "");
  const isMobile = useIsMobile();
  const drawn = useDrawing(1700, 150);
  const [hover, setHover] = useState<number | null>(null);
  const W = isMobile ? 326 : 545;
  const H = isMobile ? 200 : 316;
  const L = 34;
  const R = 104;
  const top0 = 14;
  const B = 22;
  const n = data.length - 1;
  const last = data[n];
  const { step, top } = axis(Math.max(4, last?.added ?? 0), STEPS);
  const x = (i: number) => L + (i * (W - L - R)) / n;
  const y = (v: number) => top0 + (1 - v / top) * (H - top0 - B);
  // biome-ignore lint/correctness/useExhaustiveDependencies: x and y follow from data and size
  const [added, learned] = useMemo(() => {
    const line = (pick: (d: Series[number]) => number) =>
      data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(pick(d)).toFixed(1)}`).join("");
    return [line((d) => d.added), line((d) => d.learned)];
  }, [data, W]);

  // Where the pens are now.
  const at = drawn * n;
  const a = data[Math.floor(at)];
  const b = data[Math.min(n, Math.floor(at) + 1)];
  const between = (pick: (d: Series[number]) => number) =>
    a && b ? pick(a) + (pick(b) - pick(a)) * (at - Math.floor(at)) : 0;
  const penAdded = between((d) => d.added);
  const penLearned = between((d) => d.learned);
  const penX = x(at);
  // Keeps the two labels apart where the lines meet.
  const lift = Math.max(0, 28 - (y(penLearned) - y(penAdded)));
  const grid = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const ticks = n === 6 ? [0, 3, 6] : [0, 1, 2, 3].map((k) => Math.round((k * n) / 3));

  const pens = [
    { value: penAdded, color: ADDED, label: t("progress.growth.added"), dy: -lift },
    { value: penLearned, color: LEARNED, label: t("progress.growth.learned"), dy: 0 },
  ];

  return (
    <>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pg-plot block h-auto w-full overflow-visible"
        role="img"
        aria-label={t("progress.growth.aria", { added: last?.added ?? 0, learned: last?.learned ?? 0 })}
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
              {f.number(v)}
            </text>
          </g>
        ))}
        {ticks.map((i) => (
          <text key={i} x={x(i)} y={H - 4} textAnchor="middle">
            {n > 366
              ? f.date(data[i]?.day ?? 0, { month: "short", year: "2-digit" })
              : f.short(data[i]?.day ?? 0)}
          </text>
        ))}
        <g clipPath={`url(#${clip})`} fill="none" strokeWidth={2} strokeLinejoin="round">
          <path d={added} stroke={ADDED} />
          <path d={`${learned}L${x(n)} ${y(0)}L${x(0)} ${y(0)}Z`} fill={LEARNED} opacity={0.1} />
          <path d={learned} stroke={LEARNED} />
        </g>
        {hover !== null && (
          <line x1={x(hover)} x2={x(hover)} y1={top0} y2={H - B} stroke="var(--ink-muted)" />
        )}
        {pens.map((p) => (
          <g key={p.label}>
            <circle
              cx={penX}
              cy={y(p.value)}
              r={4.5}
              fill={p.color}
              stroke="var(--surface-raised)"
              strokeWidth={2}
            />
            <text className="pg-strong" x={penX + 10} y={y(p.value) - 2 + p.dy} fontSize={13}>
              {f.number(p.value)}
            </text>
            <text x={penX + 10} y={y(p.value) + 12 + p.dy}>
              {p.label}
            </text>
          </g>
        ))}
        <rect
          x={L}
          y={top0}
          width={W - L - R}
          height={H - top0 - B}
          fill="transparent"
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const i = Math.max(0, Math.min(n, Math.round(((e.clientX - box.left) / box.width) * n)));
            const d = data[i];
            if (!d) return;
            setHover(i);
            tip.show(
              {
                title: f.date(d.day, { month: "long", day: "numeric", year: "numeric" }),
                rows: [
                  { color: ADDED, label: t("progress.growth.added"), value: f.number(d.added) },
                  { color: LEARNED, label: t("progress.growth.learned"), value: f.number(d.learned) },
                ],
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

export function GrowthChart({ stats, window: w }: { stats: Stats; window: Window }) {
  const t = useT();
  const f = useFormat();
  const data = useMemo(() => growth(stats, w), [stats, w]);
  // One row a day would be hundreds: weekly for a year, every four weeks beyond.
  const every = data.length > 370 ? 28 : data.length > 45 ? 7 : 1;
  return (
    <ChartPanel
      title={t("progress.growth.title")}
      note={t("progress.growth.note")}
      chart={<Lines data={data} />}
      table={{
        head: [t("progress.day"), t("progress.growth.added"), t("progress.growth.learned")],
        rows: [...data]
          .reverse()
          .filter((_, i) => i % every === 0)
          .map((d) => ({
            key: d.day,
            cells: [
              f.date(d.day, { month: "short", day: "numeric", year: "numeric" }),
              f.number(d.added),
              f.number(d.learned),
            ],
          })),
      }}
    />
  );
}
