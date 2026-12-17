/**
 * The daily streak, from the review log. Past days are closed once (written to StreakDay) and then
 * read back, so they stay as they were; today is computed live.
 */
import type { StreakDto } from "@sokra/shared";
import { dueTimeline, endOfDay } from "../cards/schedule.ts";
import { inRotation, loadCards } from "../cards/store.ts";
import type { DataContext } from "../db.ts";
import { type ClosedStatus, walk } from "./walk.ts";

/** Local date as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function startOf(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function nextDay(day: string): string {
  const date = startOf(day);
  date.setDate(date.getDate() + 1);
  return dayKey(date);
}

export function dayStatus(due: number, reviews: number, goal: number): "done" | "auto" | "open" {
  if (due === 0) return reviews > 0 ? "done" : "auto";
  return reviews >= Math.min(goal, due) ? "done" : "open";
}

export async function streak(ctx: DataContext, dailyGoal: number, now = new Date()): Promise<StreakDto> {
  const today = dayKey(now);
  const events = await ctx.db.reviewEvent.findMany({
    select: { reviewedAt: true },
    orderBy: { reviewedAt: "asc" },
  });
  const reviewsByDay = new Map<string, number>();
  for (const e of events) {
    const key = dayKey(e.reviewedAt);
    reviewsByDay.set(key, (reviewsByDay.get(key) ?? 0) + 1);
  }

  const cards = (await loadCards(ctx, { status: "active" })).filter(inRotation).map((c) => {
    const since = c.row.scheduleResetAt ?? c.row.createdAt;
    const reviews = c.row.scheduleResetAt
      ? c.row.reviews.filter((r) => r.reviewedAt >= since)
      : c.row.reviews;
    return { since, timeline: dueTimeline(since, reviews) };
  });

  /** Cards due on a day: their state at the start of the day puts them due before its end. */
  const dueOn = (day: string) => {
    const start = startOf(day);
    const end = endOfDay(start);
    let due = 0;
    for (const { since, timeline } of cards) {
      if (since > end) continue;
      let entry = timeline[0];
      for (const t of timeline) {
        if (t.from < start) entry = t;
        else break;
      }
      if (entry && entry.due <= end) due++;
    }
    return due;
  };

  const first = events[0] ? dayKey(events[0].reviewedAt) : null;
  const stored = new Map((await ctx.db.streakDay.findMany()).map((d) => [d.day, d]));
  const closed: { day: string; status: ClosedStatus }[] = [];
  if (first) {
    for (let day = first; day < today; day = nextDay(day)) {
      let row = stored.get(day);
      if (!row) {
        const due = dueOn(day);
        const reviews = reviewsByDay.get(day) ?? 0;
        const status = dayStatus(due, reviews, dailyGoal);
        row = await ctx.db.streakDay.upsert({
          where: { day },
          create: {
            day,
            status: status === "open" ? "missed" : status,
            due,
            reviews,
            goal: dailyGoal,
            deviceId: ctx.deviceId,
          },
          update: {},
        });
      }
      closed.push({ day, status: row.status });
    }
  }

  const due = dueOn(today);
  const reviews = reviewsByDay.get(today) ?? 0;
  const target = Math.min(dailyGoal, due);
  const state = dayStatus(due, reviews, dailyGoal);
  return { ...walk({ closed, today, todayState: state }), goal: { reviews, due, dailyGoal, target, state } };
}
