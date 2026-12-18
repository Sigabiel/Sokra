/**
 * The streak rules as a pure function over closed days, so they are easy to test.
 *
 * - A day counts (done or auto) and adds one to the streak.
 * - Every FREEZE_EVERY days of streak earn a freeze, up to FREEZE_MAX held at once.
 * - A missed day uses a freeze if there is one: the streak survives but does not grow (frozen).
 *   Without a freeze the streak ends.
 * - Today never breaks the streak: until the goal is reached it is just open.
 */
import {
  FREEZE_EVERY,
  FREEZE_MAX,
  STREAK_MILESTONES,
  type StreakDayState,
  type StreakDto,
} from "@sokra/shared";

export type ClosedStatus = "done" | "auto" | "missed";

export interface WalkInput {
  /** Closed days, oldest first, without gaps. */
  closed: { day: string; status: ClosedStatus }[];
  today: string;
  todayState: "done" | "auto" | "open";
}

export type WalkResult = Omit<StreakDto, "goal">;

export function walk({ closed, today, todayState }: WalkInput): WalkResult {
  let current = 0;
  let best = 0;
  let since: string | null = null;
  let have = 0;
  let progress = 0;
  let lastEarned: string | null = null;
  let lastUsed: string | null = null;
  let lost: WalkResult["lost"] = null;
  const reached = new Map<number, string>();
  const days: { day: string; state: StreakDayState }[] = [];

  const count = (day: string) => {
    if (current === 0) since = day;
    current++;
    best = Math.max(best, current);
    for (const m of STREAK_MILESTONES) if (current === m && !reached.has(m)) reached.set(m, day);
    progress++;
    if (progress === FREEZE_EVERY) {
      progress = 0;
      if (have < FREEZE_MAX) {
        have++;
        lastEarned = day;
      }
    }
  };

  for (const { day, status } of closed) {
    if (status === "missed") {
      if (current > 0 && have > 0) {
        have--;
        lastUsed = day;
        days.push({ day, state: "frozen" });
      } else {
        if (current > 0) lost = { length: current, endedOn: day };
        current = 0;
        progress = 0;
        since = null;
        days.push({ day, state: "missed" });
      }
      continue;
    }
    count(day);
    days.push({ day, state: status });
  }
  if (todayState !== "open") count(today);
  days.push({ day: today, state: todayState });

  return {
    today,
    current,
    best,
    since,
    freezes: { have, max: FREEZE_MAX, every: FREEZE_EVERY, progress, lastEarned, lastUsed },
    lost,
    milestones: STREAK_MILESTONES.map((d) => ({ days: d, reachedOn: reached.get(d) ?? null })),
    days,
  };
}
