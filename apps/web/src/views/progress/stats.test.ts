import type { ProgressConcept, ProgressDto } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import {
  axis,
  buckets,
  buildStats,
  dayDate,
  dayNumber,
  dayOf,
  growth,
  lastActiveDay,
  level,
  monthStart,
  recall,
  recallSeries,
  totals,
  weekday,
  windowOf,
} from "./stats.ts";

const MIN = 60_000;
const concept = (id: string, moduleId: string, added: string | null, learned: string | null = null) =>
  ({
    id,
    name: id,
    moduleId,
    added,
    learned,
    standing: learned ? "learned" : "kept",
    goal: moduleId === "m1" ? "until_exam" : "long_term",
    memory: added ? [[[added, 10]]] : [],
  }) satisfies ProgressConcept;

const dto: ProgressDto = {
  today: "2026-12-30",
  first: "2026-11-10",
  dailyGoal: 20,
  forgetting: { decay: -0.5, factor: 0.9 ** -2 - 1 },
  modules: [
    { id: "m1", name: "Analysis II", exam: "2027-02-01" },
    { id: "m2", name: "Machine Learning", exam: null },
  ],
  concepts: [
    concept("gradient", "m1", "2026-11-10", "2026-12-05"),
    concept("gradient", "m2", "2026-12-20"),
    concept("hessian", "m1", "2026-12-28"),
    concept("only-named", "m1", null),
  ],
  cardDays: [
    { day: "2026-11-10", moduleId: "m1", goal: "until_exam", reviews: 4, forgot: 1, ms: MIN, concepts: [0] },
    {
      day: "2026-12-28",
      moduleId: "m1",
      goal: "until_exam",
      reviews: 6,
      forgot: 1,
      ms: 5 * MIN,
      concepts: [0, 2],
    },
    {
      day: "2026-12-28",
      moduleId: "m2",
      goal: "long_term",
      reviews: 4,
      forgot: 1,
      ms: 4 * MIN,
      concepts: [1],
    },
  ],
  sessions: [
    {
      id: "l1",
      lecture: true,
      title: "Extrema",
      moduleId: "m1",
      days: [
        { day: "2026-12-27", ms: 20 * MIN, concepts: [2] },
        { day: "2026-12-28", ms: 30 * MIN, concepts: [2, 3] },
      ],
    },
    {
      id: "s1",
      lecture: false,
      title: "Q&A",
      moduleId: null,
      days: [{ day: "2026-12-29", ms: MIN, concepts: [] }],
    },
  ],
};
const day = dayNumber;

describe("days", () => {
  it("are whole numbers with Monday first", () => {
    expect(dayDate(day("2026-12-30")).toISOString()).toBe("2026-12-30T00:00:00.000Z");
    expect(weekday(day("2026-12-28"))).toBe(0);
    expect(weekday(day("2027-01-03"))).toBe(6);
    expect(monthStart(day("2026-12-30"), -11)).toBe(day("2026-01-01"));
    expect(monthStart(day("2026-12-30"), 1)).toBe(day("2027-01-01"));
  });
});

describe("stats", () => {
  const stats = buildStats(dto);

  it("count a concept once across modules: new with the first, learned with the last", () => {
    expect(stats.concepts.map((c) => c.id)).toEqual(["gradient", "hessian"]);
    expect(stats.concepts[0]).toMatchObject({ added: day("2026-11-10"), learned: null });
    expect(buildStats(dto, "m1").concepts[0]?.learned).toBe(day("2026-12-05"));
  });

  it("add up a range", () => {
    const week = windowOf(stats, "7");
    expect(week).toMatchObject({ from: day("2026-12-24"), to: day("2026-12-30"), monthly: false });
    expect(totals(stats, week)).toMatchObject({
      lectures: 1,
      added: 1,
      addedInLectures: 1,
      repeated: 2,
      learned: 0,
      reviews: 10,
      remembered: 0.8,
      ms: 60 * MIN,
      lectureMs: 50 * MIN,
      activeDays: 3,
    });
    expect(totals(stats, { from: 0, to: 1 }).remembered).toBeNull();
  });

  it("filter by module", () => {
    const only = buildStats(dto, "m2");
    expect(only.lectures).toEqual([]);
    expect(totals(only, windowOf(only, "7"))).toMatchObject({ reviews: 4, repeated: 1, activeDays: 1 });
  });

  it("list a lecture once, on its last day, with every concept", () => {
    expect(stats.lectures).toMatchObject([{ id: "l1", day: day("2026-12-28"), ms: 50 * MIN }]);
    expect(stats.lectures[0]?.concepts.map((c) => c.id)).toEqual(["hessian", "only-named"]);
  });

  it("know the shade of a day and the newest active one", () => {
    expect(level(dayOf(stats, day("2026-12-28")))).toBe(3);
    expect(level(dayOf(stats, day("2026-12-29")))).toBe(1);
    expect(level(dayOf(stats, day("2026-12-30")))).toBe(0);
    expect(lastActiveDay(stats)).toBe(day("2026-12-29"));
  });
});

describe("windows", () => {
  const stats = buildStats(dto);

  it("compare only with days since the learner started", () => {
    expect(windowOf(stats, "7").previous).toEqual({ from: day("2026-12-17"), to: day("2026-12-23") });
    expect(windowOf(stats, "30").previous).toBeNull();
  });

  it("start at the first day for all time, per day while that is recent", () => {
    expect(windowOf(stats, "all")).toMatchObject({ from: day("2026-11-10"), monthly: false });
    const old = buildStats({ ...dto, cardDays: [{ ...dto.cardDays[0], day: "2025-04-02" } as never] });
    const all = windowOf(old, "all");
    expect(all.monthly).toBe(true);
    expect(buckets(old, all)).toHaveLength(21);
    expect(buckets(old, all)[0]).toMatchObject({ day: day("2025-04-01"), reviews: 4 });
    const fresh = buildStats({ ...dto, cardDays: [], sessions: [] });
    expect(buckets(fresh, windowOf(fresh, "all"))).toHaveLength(7);
  });

  it("cover twelve calendar months, up to today", () => {
    const year = buckets(stats, windowOf(stats, "12m"));
    expect(year).toHaveLength(12);
    expect(year.at(-1)).toMatchObject({ reviews: 10, lectureMs: 50 * MIN, sessionMs: MIN });
  });
});

describe("growth", () => {
  it("starts with what was there before the range", () => {
    const stats = buildStats(dto, "m1");
    const lines = growth(stats, windowOf(stats, "7"));
    expect(lines[0]).toMatchObject({ day: day("2026-12-24"), added: 1, learned: 1 });
    expect(lines.at(-1)).toMatchObject({ day: day("2026-12-30"), added: 2, learned: 1 });
  });
});

describe("learning goals", () => {
  const stats = buildStats(dto);

  it("a concept in several modules is kept for the longest-lasting goal", () => {
    expect(stats.concepts.map((c) => c.goal)).toEqual(["long_term", "until_exam"]);
    expect(buildStats(dto, "m1").concepts[0]?.goal).toBe("until_exam");
  });

  it("split cards and concepts", () => {
    const week = windowOf(stats, "7");
    const monday = buckets(stats, week)[4];
    expect(monday?.byGoal).toEqual({ long_term: 4, until_exam: 6, reference: 0, open: 0 });
    expect(growth(stats, week).at(-1)?.byGoal).toMatchObject({ long_term: 1, until_exam: 1 });
  });

  it("count concepts for reference only once they came up", () => {
    const lookup = { ...concept("schwarz", "m1", null), goal: "reference" as const };
    const s = buildStats({ ...dto, concepts: [...dto.concepts, lookup] });
    expect(s.concepts.at(-1)).toMatchObject({ id: "schwarz", added: null, goal: "reference" });
    expect(totals(s, windowOf(s, "all")).added).toBe(2);
  });

  it("recall falls along the forgetting curve: 90 % after as many days as the stability", () => {
    const only = buildStats(dto, "m1");
    const [gradient] = only.concepts;
    if (!gradient) throw new Error("missing");
    expect(recall(only, gradient, day("2026-11-09"))).toBeNull();
    expect(recall(only, gradient, day("2026-11-10"))).toBe(1);
    expect(recall(only, gradient, day("2026-11-20"))).toBeCloseTo(0.9);
    // Two cards: the average of both.
    const both = stats.concepts[0];
    expect(both && recall(stats, both, day("2026-12-20"))).toBeCloseTo(
      ((recall(only, gradient, day("2026-12-20")) ?? 0) + 1) / 2,
    );
  });

  it("the curve goes on past today and always has today on it", () => {
    for (const range of ["7", "30", "12m", "all"] as const) {
      const w = windowOf(stats, range);
      const series = recallSeries(stats, w);
      expect(series.some((d) => d.day === stats.today)).toBe(true);
      expect(series.length).toBeLessThanOrEqual(152);
      expect(series[0]?.day).toBeGreaterThanOrEqual(w.from);
      expect(series.at(-1)?.recall.until_exam).toBeLessThan(
        series.find((d) => d.day === stats.today)?.recall.until_exam ?? 0,
      );
    }
  });
});

describe("axis", () => {
  it("rounds up to at most four steps", () => {
    expect(axis(37, [1, 5, 10, 20])).toEqual({ step: 10, top: 40 });
    expect(axis(0, [1, 5])).toEqual({ step: 1, top: 2 });
    expect(axis(9000, [1, 5])).toEqual({ step: 3000, top: 9000 });
  });
});
