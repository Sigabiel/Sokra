/**
 * Daily pace of lectures: after two lectures in a day a gentle hint, from the third on a clear
 * recommendation to review instead, with a forecast of due cards for the next 14 days with and
 * without this lecture. Days are the learner's local days (the browser sends its UTC offset).
 */
import type { ForecastDay, LecturePace } from "@sokra/shared";
import type { Card } from "ts-fsrs";
import { newCard, projectReviews } from "../cards/schedule.ts";
import { inRotation, loadCards } from "../cards/store.ts";
import type { DataContext } from "../db.ts";
import { counts } from "./progress.ts";

const DAY = 24 * 3600 * 1000;
const LIVE = { deletedAt: null } as const;
export const FORECAST_DAYS = 14;

/**
 * Start of the learner's day. `tzOffset` is the browser's `Date.getTimezoneOffset()` (minutes,
 * UTC minus local); without one the server's own time zone counts.
 */
export function learnerDayStart(now: Date, tzOffset: number | null): Date {
  if (tzOffset === null) {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start;
  }
  const local = now.getTime() - tzOffset * 60_000;
  const midnight = Math.floor(local / DAY) * DAY;
  return new Date(midnight + tzOffset * 60_000);
}

/** The learner's calendar date of a point in time. */
export function learnerDate(at: Date, tzOffset: number | null): string {
  if (tzOffset === null) {
    const y = at.getFullYear();
    const m = String(at.getMonth() + 1).padStart(2, "0");
    const d = String(at.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return new Date(at.getTime() - tzOffset * 60_000).toISOString().slice(0, 10);
}

/** How strongly to recommend reviewing instead, from the lectures already held today. */
export function paceLevel(lecturesToday: number): LecturePace["level"] {
  if (lecturesToday >= 3) return "serious";
  if (lecturesToday >= 2) return "gentle";
  return "none";
}

/**
 * Cards due per day for the next `days` days, starting tomorrow: once for the existing cards, once
 * with `added` new cards learned now. Each card's FSRS schedule is replayed with "good" ratings at
 * the time it comes due (what is due today is reviewed today); a card counts once per day.
 */
export function forecastDue(
  cards: Card[],
  added: number,
  now: Date,
  dayStart: Date,
  tzOffset: number | null,
  days = FORECAST_DAYS,
): ForecastDay[] {
  const from = dayStart.getTime() + DAY;
  const until = new Date(from + days * DAY);
  const count = (card: Card) => {
    const hit = new Array<number>(days).fill(0);
    for (const at of projectReviews(card, now, until)) {
      const index = Math.floor((at.getTime() - from) / DAY);
      if (index >= 0 && index < days) hit[index] = 1;
    }
    return hit;
  };
  const without = new Array<number>(days).fill(0);
  for (const card of cards) {
    const hit = count(card);
    for (let i = 0; i < days; i++) without[i] = (without[i] ?? 0) + (hit[i] ?? 0);
  }
  const each = count(newCard(now));
  return without.map((value, i) => ({
    date: learnerDate(new Date(from + i * DAY + DAY / 2), tzOffset),
    without: value,
    with: value + (each[i] ?? 0) * added,
  }));
}

/** Cards a lecture adds: one definition card per concept, or the module's average when higher. */
export function expectedCards(newConcepts: number, moduleCards: number, moduleConcepts: number): number {
  const average = moduleConcepts > 0 ? moduleCards / moduleConcepts : 1;
  return Math.round(newConcepts * Math.max(1, average));
}

/** Lectures held today (a learner message today), other than `exceptSessionId`. */
export async function lecturesToday(ctx: DataContext, dayStart: Date, exceptSessionId?: string) {
  return ctx.db.session.count({
    where: {
      ...LIVE,
      kind: "lecture",
      ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}),
      messages: { some: { ...LIVE, role: "user", createdAt: { gte: dayStart } } },
    },
  });
}

export async function loadPace(
  ctx: DataContext & { dailyGoal: number },
  input: { sessionId: string; moduleId: string; chapterTerms: { goal: string | null; state: string }[] },
  tzOffset: number | null,
  now = new Date(),
): Promise<LecturePace> {
  const dayStart = learnerDayStart(now, tzOffset);
  const held = await lecturesToday(ctx, dayStart, input.sessionId);
  const unlockedToday = await ctx.db.moduleTerm.count({
    where: { ...LIVE, state: "in_rotation", unlockedAt: { gte: dayStart }, outlineNode: LIVE },
  });
  const newConcepts = input.chapterTerms.filter(
    (t) => t.state === "not_covered" && counts({ goal: t.goal, state: "not_covered" }),
  ).length;
  const cards = (await loadCards(ctx, { status: "active" })).filter(inRotation);
  const moduleCards = cards.filter((c) => c.row.moduleId === input.moduleId && c.row.conceptId);
  const moduleConcepts = new Set(moduleCards.map((c) => c.row.conceptId)).size;
  const newCards = expectedCards(newConcepts, moduleCards.length, moduleConcepts);
  return {
    lecturesToday: held,
    unlockedToday,
    newConcepts,
    newCards,
    dailyGoal: ctx.dailyGoal,
    level: paceLevel(held),
    forecast: forecastDue(
      cards.map((c) => c.replayed.card),
      newCards,
      now,
      dayStart,
      tzOffset,
    ),
  };
}
