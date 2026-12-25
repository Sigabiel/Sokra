import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { motionMs } from "@/lib/motion.ts";

/** Matches `duration-(--duration-base)` below, with a little room for the last frame. */
const EXIT_MS = 280;

/**
 * Content that unfolds and folds up in place. Its height follows the content, so something that
 * loads after opening grows smoothly too. Closed content is not in the page.
 */
export function Expander({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  // Open from the start (a link to it): shown at once, without motion.
  const [height, setHeight] = useState<number | undefined>(open ? undefined : 0);
  const content = useRef<HTMLDivElement>(null);
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const el = content.current;
    if (!mounted || !el) return;
    if (!open) {
      setHeight(0);
      const timer = setTimeout(() => setMounted(false), motionMs(EXIT_MS));
      return () => clearTimeout(timer);
    }
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div
      inert={!open}
      style={{ height }}
      className="overflow-clip transition-[height] duration-(--duration-base) ease-(--ease-in-out)"
    >
      <div ref={content}>{children}</div>
    </div>
  );
}
