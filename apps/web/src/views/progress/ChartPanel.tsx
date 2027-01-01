import { type ReactNode, useState } from "react";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { BuildPanel } from "./motion.tsx";

/** Frame of a chart: title, a line below it (legend or note), and the same data as a table. */
export function ChartPanel({
  title,
  note,
  chart,
  table,
  aside,
}: {
  title: string;
  note: ReactNode;
  chart: ReactNode;
  table: { head: string[]; rows: { key: number; cells: string[] }[] };
  /** A second part to the right of the chart, below it on narrow screens. */
  aside?: ReactNode;
}) {
  const t = useT();
  const [asTable, setAsTable] = useState(false);
  return (
    <BuildPanel
      className={aside ? "grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px]" : undefined}
      aria-label={title}
    >
      <div className="flex min-w-0 flex-col px-4 py-3.5 md:px-5 md:py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="type-heading">{title}</h2>
          <button
            type="button"
            className="shrink-0 type-small text-primary underline-offset-4 hover:underline max-md:py-2"
            onClick={() => setAsTable((v) => !v)}
          >
            {t(asTable ? "progress.showChart" : "progress.showTable")}
          </button>
        </div>
        <div className="mb-2 flex min-h-[18px] flex-wrap gap-x-4 gap-y-1 type-small text-muted-foreground">
          {note}
        </div>
        {asTable ? (
          <div className="max-h-60 overflow-auto">
            <table className="w-full type-small tabular-nums">
              <thead className="sticky top-0 bg-card text-muted-foreground">
                <tr>
                  {table.head.map((h) => (
                    <th key={h} className="py-1 text-right font-normal first:text-left">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => (
                  <tr key={r.key} className="border-t">
                    {r.cells.map((cell, i) => (
                      <td key={table.head[i]} className="py-1 text-right first:text-left">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          chart
        )}
      </div>
      {aside && <div className="px-4 py-3.5 max-lg:border-t md:px-5 md:py-4 lg:border-l">{aside}</div>}
    </BuildPanel>
  );
}

export function LegendItem({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className="size-2.5 rounded-[3px]" style={{ background: color }} />
      {children}
    </span>
  );
}
