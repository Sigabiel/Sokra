/**
 * How the Progress view builds itself up (README › Motion, "Progress builds itself up"): a panel
 * holds its first frame until it is in view, then runs once. The CSS half is in progress.css.
 * Remount a panel (`key`) to run it again. With reduced motion everything is there from the start.
 */
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";

/** wait: first frame. run: building up. done: at rest; changes no longer animate the panel. */
type Phase = "wait" | "run" | "done";
/** Longer than any panel takes. */
const RUN_MS = 3500;

const PhaseContext = createContext<Phase>("done");
export const useStarted = () => useContext(PhaseContext) !== "wait";

export function BuildPanel({
  className,
  children,
  ...props
}: { className?: string; children: ReactNode } & Pick<
  React.ComponentProps<"section">,
  "aria-label" | "aria-labelledby"
>) {
  const ref = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState<Phase>(() => (prefersReducedMotion() ? "done" : "wait"));

  useEffect(() => {
    const el = ref.current;
    if (phase !== "wait" || !el) return;
    // A panel taller than the screen can never be 30 % visible on a phone, hence the lower second step.
    const eyes = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.intersectionRatio >= 0.3 || e.intersectionRect.height > innerHeight * 0.4))
          setPhase("run");
      },
      { threshold: [0, 0.1, 0.2, 0.3] },
    );
    eyes.observe(el);
    return () => eyes.disconnect();
  }, [phase]);
  useEffect(() => {
    if (phase !== "run") return;
    const timer = window.setTimeout(() => setPhase("done"), RUN_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  return (
    <section
      ref={ref}
      className={cn("min-w-0 rounded-lg border bg-card", className)}
      data-build={phase === "done" ? undefined : phase}
      {...props}
    >
      <PhaseContext value={phase}>{children}</PhaseContext>
    </section>
  );
}

const easeOut = (t: number) => 1 - (1 - t) ** 4;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Runs `step` every frame with 0 to 1 over `ms`, after `delay`. Returns how to stop it. */
function tween(ms: number, delay: number, curve: (t: number) => number, step: (value: number) => void) {
  const start = performance.now() + delay;
  let frame = requestAnimationFrame(function next(now) {
    const t = Math.min(1, Math.max(0, (now - start) / ms));
    step(curve(t));
    if (t < 1) frame = requestAnimationFrame(next);
  });
  return () => cancelAnimationFrame(frame);
}

/** 0 until the panel starts, then to 1: how far a line is drawn. */
export function useDrawing(ms: number, delay: number): number {
  const started = useStarted();
  const [value, setValue] = useState(() => (prefersReducedMotion() ? 1 : 0));
  useEffect(() => {
    if (!started || prefersReducedMotion()) return;
    return tween(ms, delay, easeInOut, setValue);
  }, [started, ms, delay]);
  return value;
}

/** Numbers last shown, by name, so that the next range counts on from them instead of from zero. */
export type Shown = React.RefObject<Record<string, number>>;

/** A number that counts up to `value`. Screen readers only get the final one. */
export function Counter({
  name,
  value,
  format,
  order,
  shown,
}: {
  name: string;
  value: number;
  format: (value: number) => string;
  /** Place in the row: later ones start later. */
  order: number;
  shown: Shown;
}) {
  const started = useStarted();
  const [display, setDisplay] = useState(() => (prefersReducedMotion() ? value : (shown.current[name] ?? 0)));
  useEffect(() => {
    if (!started) return;
    const from = shown.current[name] ?? 0;
    if (prefersReducedMotion() || from === value) {
      shown.current[name] = value;
      setDisplay(value);
      return;
    }
    return tween(1100, 350 + order * 110, easeOut, (e) => {
      const now = from + (value - from) * e;
      shown.current[name] = now;
      setDisplay(now);
    });
  }, [started, name, value, order, shown]);
  return (
    <>
      <span aria-hidden>{format(display)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}
