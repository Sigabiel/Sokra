/**
 * Particles for streak moments: sparks, embers, ice shards, glints, snow and rings, played with the
 * Web Animations API on a fixed overlay. Only call this behind `celebrate()`: it respects reduced
 * motion and the "Streak animations" setting.
 */
import { prefersReducedMotion } from "./motion.ts";

export type Palette = "fire" | "ice" | "easy";
const PAL: Record<Palette, string[]> = {
  fire: ["var(--streak-core)", "var(--streak-tip)", "var(--streak)"],
  ice: ["white", "var(--freeze-soft)", "var(--freeze-light)", "var(--freeze)"],
  easy: ["white", "color-mix(in oklab, var(--rate-easy) 35%, white)", "var(--rate-easy)"],
};

export interface Burst {
  type: "spark" | "line" | "ember" | "implode" | "shard" | "glint" | "snow" | "ring";
  n?: number;
  /** Delay before the first particle, ms. */
  delay?: number;
  /** Spread of start times, ms. */
  spread?: number;
  /** Distance for bursts, radius for implode and glints, height for embers and snow (px). */
  dist?: number;
  /** Extra fall at the end of a burst (px). */
  gravity?: number;
  /** Width of the area embers and snow start from (px). */
  width?: number;
  palette?: Palette;
  /** Ring: start size and growth factor. */
  size?: number;
  grow?: number;
}

let overlay: HTMLDivElement | null = null;
function layer(): HTMLDivElement {
  if (overlay?.isConnected) return overlay;
  overlay = document.createElement("div");
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:80;overflow:hidden";
  document.body.appendChild(overlay);
  return overlay;
}

const rr = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)] as T;

function dot(x: number, y: number, w: number, h: number, css: string): HTMLElement {
  const e = document.createElement("i");
  e.style.cssText = `position:absolute;left:${x - w / 2}px;top:${y - h / 2}px;width:${w}px;height:${h}px;${css}`;
  layer().appendChild(e);
  return e;
}

function play(e: HTMLElement, frames: Keyframe[], duration: number, delay: number, easing: string) {
  const a = e.animate(frames, { duration, delay, easing, fill: "both" });
  a.onfinish = () => e.remove();
  a.oncancel = () => e.remove();
}

const STAR = "polygon(50% 0,58% 42%,100% 50%,58% 58%,50% 100%,42% 58%,0 50%,42% 42%)";
const DIAMOND = "polygon(50% 0,100% 50%,50% 100%,0 50%)";
const FLAKE =
  '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="var(--freeze-light)" stroke-width="2.2" stroke-linecap="round"><path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/></svg>';

/** Plays bursts at the centre of `anchor` (or at a point in viewport coordinates). */
export function burst(anchor: Element | { x: number; y: number }, bursts: Burst[]) {
  if (typeof document === "undefined") return;
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : null;
  const x = r ? r.left + r.width / 2 : (anchor as { x: number }).x;
  const y = r ? r.top + r.height / 2 : (anchor as { y: number }).y;
  for (const b of bursts) emit(x, y, b);
}

function emit(x: number, y: number, b: Burst) {
  const pal = PAL[b.palette ?? "fire"];
  const n = b.n ?? 10;
  for (let k = 0; k < n; k++) {
    const delay = (b.delay ?? 0) + Math.random() * (b.spread ?? 0);
    const a = rr(0, Math.PI * 2);
    switch (b.type) {
      case "spark": {
        const d = (b.dist ?? 120) * rr(0.35, 1);
        const dx = Math.cos(a) * d;
        const dy = Math.sin(a) * d;
        const g = (b.gravity ?? 50) * rr(0.5, 1.2);
        const s = rr(4, 9);
        const c = pick(pal);
        const e = dot(x, y, s, s, `border-radius:50%;background:${c};box-shadow:0 0 ${s * 1.6}px ${c}`);
        play(
          e,
          [
            { translate: "0 0", opacity: 0, scale: 1 },
            { opacity: 1, offset: 0.08 },
            { translate: `${dx * 0.78}px ${dy * 0.78}px`, offset: 0.5 },
            { translate: `${dx}px ${dy + g}px`, opacity: 0, scale: 0.2 },
          ],
          rr(750, 1300),
          delay,
          "cubic-bezier(.15,.8,.3,1)",
        );
        break;
      }
      case "line": {
        const d = (b.dist ?? 160) * rr(0.6, 1);
        const c = pick(pal);
        const e = dot(
          x,
          y,
          rr(16, 30),
          3,
          `border-radius:2px;background:${c};box-shadow:0 0 6px ${c};rotate:${a}rad`,
        );
        play(
          e,
          [
            { translate: "0 0", opacity: 0, scale: "1 1" },
            { opacity: 1, offset: 0.08 },
            { translate: `${Math.cos(a) * d}px ${Math.sin(a) * d}px`, opacity: 0, scale: "0.15 1" },
          ],
          rr(450, 700),
          delay,
          "cubic-bezier(.15,.8,.3,1)",
        );
        break;
      }
      case "ember": {
        const h = (b.dist ?? 120) * rr(0.6, 1.1);
        const w = rr(-24, 24);
        const s = rr(3, 7);
        const c = pick(pal);
        const e = dot(
          x + rr(-(b.width ?? 60) / 2, (b.width ?? 60) / 2),
          y + rr(-10, 10),
          s,
          s,
          `border-radius:50%;background:${c};box-shadow:0 0 ${s * 1.6}px ${c}`,
        );
        play(
          e,
          [
            { translate: "0 0", opacity: 0, scale: 1 },
            { opacity: 1, offset: 0.1 },
            { translate: `${w}px ${-h / 2}px`, offset: 0.5 },
            { translate: `${-w * 0.6}px ${-h}px`, opacity: 0, scale: 0.2 },
          ],
          rr(1200, 2100),
          delay,
          "cubic-bezier(.3,.5,.6,1)",
        );
        break;
      }
      case "implode": {
        const d = (b.dist ?? 100) * rr(0.7, 1.15);
        const sx = Math.cos(a) * d;
        const sy = Math.sin(a) * d;
        const s = rr(4, 9);
        const c = pick(pal);
        const ice = b.palette === "ice";
        const e = dot(
          x,
          y,
          s,
          ice ? s * 2 : s,
          ice
            ? `clip-path:${DIAMOND};background:${c}`
            : `border-radius:50%;background:${c};box-shadow:0 0 ${s * 1.6}px ${c}`,
        );
        play(
          e,
          [
            { translate: `${sx}px ${sy}px`, opacity: 0, scale: 0.6, rotate: "0deg" },
            { opacity: 1, offset: 0.15 },
            { translate: "0 0", opacity: 0, scale: 1.1, rotate: `${rr(90, 300)}deg` },
          ],
          rr(380, 560),
          delay,
          "cubic-bezier(.55,0,.85,.4)",
        );
        break;
      }
      case "shard": {
        const d = (b.dist ?? 140) * rr(0.35, 1);
        const dx = Math.cos(a) * d;
        const dy = Math.sin(a) * d;
        const g = (b.gravity ?? 30) * rr(0.5, 1.3);
        const e = dot(x, y, rr(5, 10), rr(10, 20), `clip-path:${DIAMOND};background:${pick(pal.slice(1))}`);
        play(
          e,
          [
            { translate: "0 0", opacity: 0, scale: 1, rotate: "0deg" },
            { opacity: 1, offset: 0.08 },
            { translate: `${dx * 0.78}px ${dy * 0.78}px`, offset: 0.5 },
            { translate: `${dx}px ${dy + g}px`, opacity: 0, scale: 0.3, rotate: `${rr(-540, 540)}deg` },
          ],
          rr(800, 1300),
          delay,
          "cubic-bezier(.15,.8,.3,1)",
        );
        break;
      }
      case "glint": {
        const d = (b.dist ?? 60) * rr(0.3, 1);
        const s = rr(10, 20);
        const e = dot(
          x + Math.cos(a) * d,
          y + Math.sin(a) * d,
          s,
          s,
          `clip-path:${STAR};background:${pick(pal.slice(0, 2))}`,
        );
        play(
          e,
          [
            { scale: 0, opacity: 0, rotate: "0deg" },
            { scale: 1, opacity: 1, offset: 0.45 },
            { scale: 0, opacity: 0, rotate: "120deg" },
          ],
          rr(500, 850),
          delay,
          "ease-in-out",
        );
        break;
      }
      case "snow": {
        const h = (b.dist ?? 110) * rr(0.6, 1.1);
        const w = rr(-20, 20);
        const s = rr(8, 15);
        const e = dot(x + rr(-(b.width ?? 200) / 2, (b.width ?? 200) / 2), y - 40 + rr(-20, 20), s, s, "");
        e.innerHTML = FLAKE;
        play(
          e,
          [
            { translate: "0 0", opacity: 0, rotate: "0deg" },
            { opacity: 1, offset: 0.1 },
            { translate: `${w}px ${h / 2}px`, offset: 0.5 },
            { translate: `${-w / 2}px ${h}px`, opacity: 0, rotate: `${rr(120, 320)}deg` },
          ],
          rr(1700, 2700),
          delay,
          "cubic-bezier(.4,.2,.6,1)",
        );
        break;
      }
      case "ring": {
        const s0 = b.size ?? 30;
        const s1 = s0 * (b.grow ?? 6);
        const e = dot(x, y, s0, s0, `border-radius:50%;border:${k ? 1.5 : 3}px solid ${pal.at(-1)}`);
        play(
          e,
          [
            { width: `${s0}px`, height: `${s0}px`, translate: "0 0", opacity: 0 },
            { opacity: 0.9, offset: 0.06 },
            {
              width: `${s1}px`,
              height: `${s1}px`,
              translate: `${-(s1 - s0) / 2}px ${-(s1 - s0) / 2}px`,
              opacity: 0,
            },
          ],
          750,
          (b.delay ?? 0) + k * 110,
          "cubic-bezier(.15,.8,.3,1)",
        );
        break;
      }
    }
  }
}

/** Flies a copy of `from` to `to` along an arc, shrinking, and resolves when it lands. */
export function flyTo(from: Element, to: Element, { delay = 0, duration = 720 } = {}): Promise<void> {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const clone = from.cloneNode(true) as HTMLElement;
  clone.removeAttribute("id");
  clone.style.cssText += `;position:absolute;left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px;margin:0;box-sizing:border-box;background:var(--surface-raised);border:1px solid var(--line-strong);border-radius:8px;box-shadow:var(--shadow-card);overflow:hidden`;
  layer().appendChild(clone);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const anim = clone.animate(
    [
      { translate: "0 0", scale: 1, opacity: 0 },
      { opacity: 1, offset: 0.06 },
      { translate: `${dx * 0.45}px ${dy * 0.45 - 70}px`, scale: 0.55, offset: 0.5 },
      { opacity: 1, offset: 0.9 },
      { translate: `${dx}px ${dy}px`, scale: 0.12, opacity: 0 },
    ],
    { duration, delay, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "both" },
  );
  return anim.finished.then(
    () => clone.remove(),
    () => clone.remove(),
  );
}

/** Whether celebrations play: the setting is on and the system does not ask for less motion. */
export function celebrationsOn(setting: boolean | undefined): boolean {
  return setting !== false && !prefersReducedMotion() && typeof Element.prototype.animate === "function";
}
