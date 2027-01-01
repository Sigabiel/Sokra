import { useState } from "react";
import { createPortal } from "react-dom";

export interface TipContent {
  title: string;
  rows: { color?: string; label: string; value: string }[];
}

/** A tooltip that follows the pointer over a chart. */
export function useTip() {
  const [tip, setTip] = useState<{ content: TipContent; x: number; y: number } | null>(null);
  return {
    show: (content: TipContent, e: React.PointerEvent) => setTip({ content, x: e.clientX, y: e.clientY }),
    hide: () => setTip(null),
    node: tip && createPortal(<Tip {...tip} />, document.body),
  };
}

const WIDTH = 184;

function Tip({ content, x, y }: { content: TipContent; x: number; y: number }) {
  return (
    <div
      role="status"
      data-testid="progress-tip"
      className="pointer-events-none fixed z-50 -translate-y-full rounded-md border bg-card px-2.5 py-2 type-small shadow-md"
      style={{
        width: WIDTH,
        left: Math.max(8, Math.min(x + 14, window.innerWidth - WIDTH - 8)),
        top: Math.max(120, y - 10),
      }}
    >
      <div className="text-muted-foreground">{content.title}</div>
      {content.rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <i className="h-[3px] w-2.5 rounded-full" style={{ background: r.color }} />
            {r.label}
          </span>
          <b className="font-semibold tabular-nums">{r.value}</b>
        </div>
      ))}
    </div>
  );
}
