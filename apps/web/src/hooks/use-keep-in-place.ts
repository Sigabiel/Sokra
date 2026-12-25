import { useCallback, useEffect, useRef } from "react";

/** Well beyond one unfolding: on a busy computer it starts late. */
const FOLLOW_MS = 900;

/**
 * Keeps an element at its place on the screen while content above it folds up or unfolds.
 * Stops as soon as the learner scrolls.
 */
export function useKeepInPlace(): (el: Element) => void {
  const stop = useRef<() => void>(() => {});
  useEffect(() => () => stop.current(), []);
  return useCallback((el: Element) => {
    stop.current();
    const top = el.getBoundingClientRect().top;
    const end = performance.now() + FOLLOW_MS;
    let frame = 0;
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    const cancel = () => stop.current();
    let listening = false;
    const follow = () => {
      // Not before the first frame: the key press that started this is still on its way up.
      if (!listening) for (const name of events) window.addEventListener(name, cancel, { passive: true });
      listening = true;
      if (!el.isConnected) return stop.current();
      const moved = el.getBoundingClientRect().top - top;
      if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: "instant" });
      if (performance.now() < end) frame = requestAnimationFrame(follow);
      else stop.current();
    };
    stop.current = () => {
      cancelAnimationFrame(frame);
      for (const name of events) window.removeEventListener(name, cancel);
    };
    frame = requestAnimationFrame(follow);
  }, []);
}
