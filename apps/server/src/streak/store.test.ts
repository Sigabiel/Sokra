import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testContext } from "../test/context.ts";
import { dayKey, streak } from "./store.ts";

let ctx: ReturnType<typeof testContext>;
const DAY = 24 * 3600 * 1000;
const now = new Date(2026, 11, 17, 12, 0, 0);
const at = (daysAgo: number, hour = 10) => {
  const d = new Date(now.getTime() - daysAgo * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};

beforeAll(async () => {
  ctx = testContext();
  const module = await ctx.db.module.create({ data: { name: "Analysis II", deviceId: ctx.deviceId } });
  // Three cards created five days ago: due (new) from then on.
  const cards = await Promise.all(
    [1, 2, 3].map((i) =>
      ctx.db.card.create({
        data: {
          moduleId: module.id,
          front: `Q${i}`,
          back: `A${i}`,
          lang: "en",
          deviceId: ctx.deviceId,
          createdAt: at(5, 8),
        },
      }),
    ),
  );
  // Five days ago all three were reviewed (goal 2 reached); four days ago one review; then nothing.
  const review = (cardId: string, daysAgo: number) =>
    ctx.db.reviewEvent.create({
      data: { cardId, rating: "good", reviewedAt: at(daysAgo), deviceId: ctx.deviceId },
    });
  for (const c of cards) await review(c.id, 5);
  await review(cards[0]?.id ?? "", 4);
});
afterAll(() => ctx.db.$disconnect());

describe("streak from the review log", () => {
  it("closes past days once and computes today live", async () => {
    const s = await streak(ctx, 2, now);
    expect(s.today).toBe(dayKey(now));
    expect(s.days[0]).toEqual({ day: dayKey(at(5)), state: "done" });
    expect(s.days.length).toBe(6);
    const rows = await ctx.db.streakDay.findMany({ orderBy: { day: "asc" } });
    expect(rows.length).toBe(5);
    expect(rows.every((r) => r.goal === 2)).toBe(true);
    // A later goal change does not rewrite closed days.
    const again = await streak(ctx, 50, now);
    expect(again.days.slice(0, 5)).toEqual(s.days.slice(0, 5));
  });

  it("caps today's target at the cards that are due", async () => {
    const s = await streak(ctx, 20, now);
    expect(s.goal.target).toBe(Math.min(20, s.goal.due));
    expect(s.goal.state).toBe(s.goal.due === 0 ? "auto" : "open");
  });
});
