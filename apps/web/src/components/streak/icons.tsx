/** Streak icons: the flame, the streak freeze crystal and milestone badges. Colors come from tokens. */
import { useId } from "react";
import { cn } from "@/lib/utils.ts";

const FLAME_OUT =
  "M12 1.8c.7 3.3 2.7 5.2 4.4 7.1 1.7 1.9 3.1 3.9 3.1 6.6 0 4.1-3.3 7.1-7.5 7.1s-7.5-3-7.5-7.1c0-2.3 1-4.1 2.5-5.5.3 1.6 1.1 2.8 2.4 3.4-.4-3.9.8-8.2 2.6-11.6z";
const FLAME_IN =
  "M12.2 11.6c.4 1.8 1.5 2.8 2.4 3.9.8 1 1.2 2 1.2 3.1 0 2.1-1.7 3.7-3.8 3.7s-3.8-1.6-3.8-3.7c0-1.5.8-2.6 1.8-3.4.1 1 .6 1.7 1.3 2-.2-2.1.2-4 .9-5.6z";
const BRANCH = "M12 2.5v19M9.4 4.6 12 6.6l2.6-2M9.4 19.4 12 17.4l2.6 2";
const HEX = "M12 1.6 21 6.8v10.4L12 22.4 3 17.2V6.8z";

/** lit: a counted day. auto: counted because nothing was due (outline). ember: no streak. */
export type FlameState = "lit" | "auto" | "ember";

export function Flame({
  state = "lit",
  size = 20,
  className,
}: {
  state?: FlameState;
  size?: number;
  className?: string;
}) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={cn("shrink-0", className)}>
      <defs>
        <linearGradient id={`${id}o`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="var(--streak)" />
          <stop offset="1" stopColor="var(--streak-tip)" />
        </linearGradient>
        <linearGradient id={`${id}i`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="var(--streak-tip)" />
          <stop offset="1" stopColor="var(--streak-core)" />
        </linearGradient>
      </defs>
      {state === "lit" && (
        <>
          <path d={FLAME_OUT} fill={`url(#${id}o)`} />
          <path d={FLAME_IN} fill={`url(#${id}i)`} />
        </>
      )}
      {state === "auto" && (
        <>
          <path d={FLAME_OUT} fill="none" stroke="var(--streak)" strokeWidth="1.6" strokeLinejoin="round" />
          <path d={FLAME_IN} fill="var(--streak-tip)" opacity="0.55" />
        </>
      )}
      {state === "ember" && (
        <>
          <path d={FLAME_OUT} fill="var(--ember)" />
          <path d={FLAME_IN} fill="var(--surface-sunken)" opacity="0.6" />
        </>
      )}
    </svg>
  );
}

export function Snowflake({
  size = 20,
  className,
  strokeWidth = 1.7,
}: {
  size?: number;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--freeze)"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      {[0, 60, 120].map((r) => (
        <path key={r} d={BRANCH} transform={`rotate(${r} 12 12)`} />
      ))}
    </svg>
  );
}

/** The streak freeze you hold: an ice hexagon. `empty` is a free slot. */
export function FreezeCrystal({
  size = 32,
  empty = false,
  className,
}: {
  size?: number;
  empty?: boolean;
  className?: string;
}) {
  const id = useId();
  if (empty)
    return (
      <svg
        width={size}
        height={size * 1.1}
        viewBox="0 0 24 24"
        aria-hidden
        className={cn("shrink-0", className)}
      >
        <path d={HEX} fill="none" stroke="var(--line-strong)" strokeWidth="1.2" strokeDasharray="2.2 2" />
      </svg>
    );
  return (
    <svg
      width={size}
      height={size * 1.1}
      viewBox="0 0 24 24"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--freeze-soft)" />
          <stop offset="1" stopColor="var(--freeze-light)" />
        </linearGradient>
      </defs>
      <path d={HEX} fill={`url(#${id}f)`} stroke="var(--freeze)" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M12 1.6 21 6.8 12 12z" fill="white" opacity="0.35" />
      <g transform="translate(5.2 5.6) scale(.57)">
        {[0, 60, 120].map((r) => (
          <path
            key={r}
            d={BRANCH}
            transform={`rotate(${r} 12 12)`}
            fill="none"
            stroke="white"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>
    </svg>
  );
}

function rosette(): string {
  const pts: string[] = [];
  for (let k = 0; k <= 120; k++) {
    const a = (k / 120) * Math.PI * 2;
    const r = 44 + 3.5 * Math.cos(14 * a);
    pts.push(`${(50 + r * Math.sin(a)).toFixed(2)},${(50 - r * Math.cos(a)).toFixed(2)}`);
  }
  return `M${pts.join("L")}Z`;
}
const ROSETTE = rosette();

/** A milestone badge (7, 30, 100, 365 days). Locked badges are grey. */
export function MilestoneBadge({
  days,
  size = 64,
  locked = false,
}: {
  days: number;
  size?: number;
  locked?: boolean;
}) {
  const id = useId();
  const fontSize = days > 99 ? 24 : 28;
  if (locked)
    return (
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0">
        <path d={ROSETTE} fill="var(--surface-sunken)" stroke="var(--line-strong)" strokeWidth="1.5" />
        <circle cx="50" cy="50" r="31" fill="none" stroke="var(--line)" strokeWidth="2" />
        <text x="50" y="60" textAnchor="middle" fontWeight="700" fontSize={fontSize} fill="var(--ink-muted)">
          {days}
        </text>
      </svg>
    );
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id={`${id}o`} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="var(--streak)" />
          <stop offset="1" stopColor="var(--streak-tip)" />
        </linearGradient>
      </defs>
      <path d={ROSETTE} fill={`url(#${id}o)`} />
      <circle
        cx="50"
        cy="50"
        r="33"
        fill="var(--surface-raised)"
        stroke="var(--streak-tip)"
        strokeWidth="2.5"
      />
      <g transform="translate(41 20) scale(.75)">
        <path d={FLAME_OUT} fill={`url(#${id}o)`} />
      </g>
      <text
        x="50"
        y="69"
        textAnchor="middle"
        fontWeight="700"
        fontSize={fontSize - 2}
        fill="var(--streak-ink)"
      >
        {days}
      </text>
    </svg>
  );
}
