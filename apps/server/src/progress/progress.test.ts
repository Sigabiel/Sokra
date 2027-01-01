import type { Rating } from "@sokra/shared";
import { fsrs } from "ts-fsrs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { replay } from "../cards/schedule.ts";
import { testContext } from "../test/context.ts";
import { computeProgress, type ProgressInput } from "./compute.ts";
import { progress } from "./store.ts";

const key = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** A time in December 2026 (day 0 is November 30, and so on). */
const at = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute);

const card = (
  conceptId: string | null,
  reviews: [number, Rating][],
  more: Partial<ProgressInput["cards"][number]> = {},
): ProgressInput["cards"][number] => ({
  moduleId: "m1",
  conceptId,
  active: true,
  deleted: false,
  retired: false,
  createdAt: at(-60),
  resetAt: null,
  reviews: reviews.map(([day, rating]) => ({ rating, reviewedAt: at(day), durationMs: 10_000 })),
  ...more,
});

const compute = (input: Partial<ProgressInput>) =>
  computeProgress(
    {
      today: "2026-12-30",
      dailyGoal: 20,
      modules: [
        { id: "m1", name: "Analysis II", exam: "2026-12-10" },
        { id: "m2", name: "Unused", exam: null },
      ],
      concepts: [{ id: "a", name: "Gradient" }],
      terms: [],
      cards: [],
      sessions: [],
      ...input,
    },
    key,
  );

/** Easy ratings grow the interval past 21 days with the second one. */
const EASY: [number, Rating][] = [
  [-50, "easy"],
  [-35, "easy"],
  [1, "easy"],
];

describe("cards", () => {
  it("adds up reviews, forgotten cards and time per day, also for deleted cards", () => {
    const p = compute({
      cards: [
        card("a", [
          [3, "good"],
          [4, "again"],
        ]),
        card(null, [[3, "hard"]], { active: false, deleted: true }),
      ],
    });
    expect(p.first).toBe("2026-12-03");
    expect(p.cardDays).toEqual([
      { day: "2026-12-03", moduleId: "m1", goal: null, reviews: 2, forgot: 0, ms: 20_000, concepts: [0] },
      { day: "2026-12-04", moduleId: "m1", goal: null, reviews: 1, forgot: 1, ms: 10_000, concepts: [0] },
    ]);
    expect(p.modules).toEqual([{ id: "m1", name: "Analysis II", exam: "2026-12-10" }]);
    expect(p.concepts[0]).toMatchObject({ added: "2026-12-03", learned: null, standing: "forgot" });
  });

  it("is empty before the first review", () => {
    expect(compute({ cards: [card("a", [])] })).toMatchObject({ first: null, concepts: [], cardDays: [] });
  });
});

describe("concepts", () => {
  const only = (cards: ProgressInput["cards"], terms: ProgressInput["terms"] = []) =>
    compute({ cards, terms }).concepts[0];

  it("are learned once every active card is at 21 days, dated by the last one", () => {
    expect(only([card("a", EASY)])?.standing).toBe("learned");
    const second = card("a", [
      [-20, "easy"],
      [5, "easy"],
    ]);
    expect(only([card("a", EASY), second])).toMatchObject({ standing: "learned", learned: "2026-12-05" });
    expect(only([card("a", EASY), card("a", [])])?.learned).toBeNull();
    expect(only([card("a", EASY), card("a", [], { active: false })])?.standing).toBe("learned");
  });

  it("stay learned when their cards retire after the exam, but not after a lapse or a reset", () => {
    expect(only([card("a", EASY, { retired: true })])?.standing).toBe("learned");
    expect(only([card("a", [...EASY, [20, "again"]])])).toMatchObject({ learned: null, standing: "forgot" });
    expect(only([card("a", EASY, { resetAt: at(10) })])).toMatchObject({ learned: null, standing: "kept" });
  });

  it("count as repeated from the second day on, and as new from the unlock", () => {
    expect(only([card("a", [[3, "again"]])])?.standing).toBe("new");
    const unlocked = [{ id: "t", moduleId: "m1", conceptId: "a", goal: null, unlockedAt: at(2) }];
    expect(only([card("a", [[3, "good"]])], unlocked)?.added).toBe("2026-12-02");
    expect(only([], unlocked)).toMatchObject({ added: "2026-12-02", standing: "new" });
  });
});

describe("learning goals", () => {
  const term = (id: string, goal: "long_term" | "until_exam" | "reference", conceptId = "a") => ({
    id,
    moduleId: "m1",
    conceptId,
    goal,
    unlockedAt: null,
  });

  it("split cards and concepts; the longest-lasting goal of a concept counts", () => {
    const p = compute({
      terms: [term("t1", "until_exam"), term("t2", "long_term")],
      cards: [card("a", [[3, "good"]]), card(null, [[3, "good"]])],
    });
    expect(p.cardDays.map((d) => [d.goal, d.reviews])).toEqual([
      ["long_term", 1],
      [null, 1],
    ]);
    expect(p.concepts[0]?.goal).toBe("long_term");
  });

  it("list concepts kept for reference without a date, and no module for them alone", () => {
    const p = compute({ terms: [term("t1", "reference")] });
    expect(p.concepts).toMatchObject([{ goal: "reference", added: null, memory: [] }]);
    expect(p.modules).toEqual([]);
    expect(compute({ terms: [term("t1", "until_exam")] }).concepts).toEqual([]);
  });

  it("keep the stability after the last review of each day, on the scheduler's own curve", () => {
    const p = compute({
      cards: [
        card("a", [
          [3, "good"],
          [3, "good"],
          [8, "good"],
        ]),
        card("a", [[4, "good"]], { active: false, deleted: true }),
      ],
    });
    const [memory] = p.concepts[0]?.memory ?? [];
    expect(p.concepts[0]?.memory).toHaveLength(1);
    expect(memory?.map(([day]) => day)).toEqual(["2026-12-03", "2026-12-08"]);
    const { decay, factor } = p.forgetting;
    // Stability is defined as the days until 90 %, and a card is scheduled for that point.
    const stability = memory?.at(-1)?.[1] ?? 0;
    expect((1 + (factor * stability) / stability) ** decay).toBeCloseTo(0.9);
    const { card: state } = replay(
      at(-60),
      [at(3), at(3), at(8)].map((reviewedAt) => ({ rating: "good", reviewedAt })),
    );
    expect(stability).toBeCloseTo(state.stability, 1);
    const ahead = new Date(state.last_review?.getTime() ?? 0);
    ahead.setDate(ahead.getDate() + 100);
    expect((1 + (factor * 100) / stability) ** decay).toBeCloseTo(fsrs().retrievability(state, ahead), 3);
  });
});

describe("lectures and sessions", () => {
  const session = (messages: [Date, boolean, string[]?][], createdAt = at(1, 0)) => ({
    id: "s",
    lecture: true,
    title: "Gradient",
    moduleId: "m1",
    createdAt,
    messages: messages.map(([when, fromLearner, unlocked = []]) => ({ at: when, fromLearner, unlocked })),
  });
  const terms = [{ id: "t", moduleId: "m1", conceptId: "a", goal: null, unlockedAt: at(2) }];
  const MIN = 60_000;

  it("measure time between messages, with long pauses cut, on the day it was spent", () => {
    const p = compute({
      terms,
      sessions: [
        session([
          [at(2, 10, 0), false],
          [at(2, 10, 3), true],
          [at(2, 12, 0), true, ["t"]],
          [at(3, 23, 58), true],
          [at(4, 0, 1), false, ["t", "gone"]],
        ]),
      ],
    });
    expect(p.sessions[0]?.days).toEqual([
      { day: "2026-12-02", ms: 8 * MIN, concepts: [0] },
      { day: "2026-12-03", ms: 8 * MIN, concepts: [0] },
    ]);
  });

  it("leave out what a fork copied, and sessions the learner never wrote in", () => {
    const messages: [Date, boolean][] = [
      [at(2, 10, 0), true],
      [at(2, 10, 1), false],
    ];
    expect(compute({ sessions: [session(messages, at(2, 11))] }).sessions).toEqual([]);
    expect(compute({ sessions: [session([[at(2), false]])] }).sessions).toEqual([]);
  });
});

describe("from the database", () => {
  let ctx: ReturnType<typeof testContext>;
  beforeAll(async () => {
    ctx = testContext();
    const { db, deviceId } = ctx;
    const module = await db.module.create({ data: { name: "Analysis II", deviceId } });
    const node = await db.moduleOutlineNode.create({
      data: { moduleId: module.id, title: "Extrema", position: 1, deviceId },
    });
    const concept = await db.concept.create({ data: { name: "Hessian matrix", lang: "en", deviceId } });
    const term = await db.moduleTerm.create({
      data: {
        outlineNodeId: node.id,
        label: "Hessian matrix",
        conceptId: concept.id,
        goal: "long_term",
        unlockedAt: at(2, 10, 4),
        position: 1,
        deviceId,
      },
    });
    const proposal = (status: string) => ({
      activity: [
        {
          tool: "propose_unlock",
          termId: term.id,
          concept: "Hessian matrix",
          evidence: "x",
          definition: null,
          status,
        },
      ],
    });
    const hold = (kind: "lecture" | "study" | "interview", status: string, deletedAt: Date | null = null) =>
      db.session.create({
        data: {
          title: "Untitled",
          kind,
          moduleId: module.id,
          outlineNodeId: node.id,
          createdAt: at(2, 9),
          deletedAt,
          deviceId,
          messages: {
            create: [
              { role: "user", text: "Hi", createdAt: at(2, 10, 0), deviceId },
              { role: "assistant", text: "…", createdAt: at(2, 10, 4), parts: proposal(status), deviceId },
            ],
          },
        },
      });
    await hold("lecture", "accepted");
    await hold("study", "accepted");
    await hold("interview", "accepted");
    await hold("lecture", "accepted", at(3));
    await db.card.create({
      data: {
        moduleId: module.id,
        conceptId: concept.id,
        front: "Q",
        back: "A",
        lang: "en",
        createdAt: at(2),
        deviceId,
        reviews: { create: [{ rating: "good", reviewedAt: at(3), durationMs: 7000, deviceId }] },
      },
    });
  });
  afterAll(() => ctx.db.$disconnect());

  it("counts lectures with their concepts, sessions and cards, without interviews and deleted ones", async () => {
    const p = await progress(ctx, 20, at(30));
    expect(p).toMatchObject({ today: "2026-12-30", first: "2026-12-02", dailyGoal: 20 });
    expect(p.sessions.map((s) => [s.lecture, s.title, s.days])).toEqual(
      expect.arrayContaining([
        [true, "Extrema", [{ day: "2026-12-02", ms: 240_000, concepts: [0] }]],
        [false, "Extrema", [{ day: "2026-12-02", ms: 240_000, concepts: [] }]],
      ]),
    );
    expect(p.sessions).toHaveLength(2);
    expect(p.concepts).toEqual([
      expect.objectContaining({ name: "Hessian matrix", added: "2026-12-02", standing: "new" }),
    ]);
    expect(p.cardDays).toEqual([expect.objectContaining({ day: "2026-12-03", reviews: 1, ms: 7000 })]);
  });
});
