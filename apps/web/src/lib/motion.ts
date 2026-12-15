import { useState } from "react";

/** Inline style for the `stagger` utility: the item's place in its group. */
export const staggerIndex = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** Whether the user asked the system for less motion. JS-driven animations check this; CSS handles the rest. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Duration for a JS-driven transition (d3, scrolling): zero when the user asked for less motion. */
export const motionMs = (ms: number) => (prefersReducedMotion() ? 0 : ms);

/**
 * The last value that was not null. A panel that slides out keeps showing what it showed, instead
 * of going blank at the start of its exit.
 */
export function useLastPresent<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
