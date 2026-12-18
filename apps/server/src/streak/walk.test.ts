import { describe, expect, it } from "vitest";
import { type ClosedStatus, walk } from "./walk.ts";

/** Consecutive days from 2026-11-01, one status per letter: d done, a auto, m missed. */
function days(pattern: string) {
  const map: Record<string, ClosedStatus> = { d: "done", a: "auto", m: "missed" };
  return [...pattern].map((ch, i) => ({
    day: `2026-11-${String(i + 1).padStart(2, "0")}`,
    status: map[ch] as ClosedStatus,
  }));
}

describe("streak rules", () => {
  it("counts done and auto days and keeps an open today", () => {
    const r = walk({ closed: days("ddad"), today: "2026-11-05", todayState: "open" });
    expect(r.current).toBe(4);
    expect(r.since).toBe("2026-11-01");
    expect(r.days.at(-1)).toEqual({ day: "2026-11-05", state: "open" });
  });

  it("adds today once the goal is reached", () => {
    expect(walk({ closed: days("dd"), today: "2026-11-03", todayState: "done" }).current).toBe(3);
  });

  it("ends the streak on a missed day without a freeze", () => {
    const r = walk({ closed: days("dddmd"), today: "2026-11-06", todayState: "open" });
    expect(r.current).toBe(1);
    expect(r.best).toBe(3);
    expect(r.lost).toEqual({ length: 3, endedOn: "2026-11-04" });
  });

  it("earns a freeze every 14 days, holds at most two, and uses one for a missed day", () => {
    const r = walk({ closed: days(`${"d".repeat(42)}m`), today: "2026-12-14", todayState: "open" });
    // 42 days earn three freezes, but only two can be held; the missed day uses one.
    expect(r.current).toBe(42);
    expect(r.freezes.have).toBe(1);
    expect(r.freezes.lastUsed).toBe(r.days.at(-2)?.day);
    expect(r.days.at(-2)?.state).toBe("frozen");
  });

  it("does not grow on a frozen day and reaches milestones", () => {
    const r = walk({ closed: days(`${"d".repeat(14)}m${"d".repeat(6)}`), today: "x", todayState: "open" });
    expect(r.current).toBe(20);
    expect(r.milestones.find((m) => m.days === 7)?.reachedOn).toBe("2026-11-07");
    expect(r.milestones.find((m) => m.days === 30)?.reachedOn).toBeNull();
  });
});
