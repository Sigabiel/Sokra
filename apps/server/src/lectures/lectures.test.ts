import type {
  ChatStreamEvent,
  ConceptDetail,
  LecturePlan,
  ModuleDetail,
  SessionDetail,
  ToolActivity,
} from "@sokra/shared";
import { createEmptyCard } from "ts-fsrs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withFakes } from "../ai/fake.ts";
import type { AiContext } from "../ai/run.ts";
import { createApp } from "../app.ts";
import { syncDefinitionCards } from "../cards/definitions.ts";
import { replay } from "../cards/schedule.ts";
import { mergeConcepts } from "../concepts/store.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";
import { findPrerequisites, learnerAnswered, unlockCheck } from "./lecture.ts";
import {
  expectedCards,
  forecastDue,
  learnerDate,
  learnerDayStart,
  lecturesToday,
  paceLevel,
} from "./pace.ts";
import { isLapsing, isLearned, progressOf } from "./progress.ts";

const DAY = 24 * 3600 * 1000;

describe("unlocking needs evidence", () => {
  const evidence = "You explained that a PID namespace hides host processes without removing them.";
  it("only for a concept of the chapter that is not covered, with evidence, after an answer", () => {
    expect(unlockCheck({ state: null, evidence, learnerAnswered: true })).toBe("unknown_concept");
    expect(unlockCheck({ state: "in_rotation", evidence, learnerAnswered: true })).toBe("not_open");
    expect(unlockCheck({ state: "known", evidence, learnerAnswered: true })).toBe("not_open");
    expect(unlockCheck({ state: "not_covered", evidence: "  ok ", learnerAnswered: true })).toBe(
      "no_evidence",
    );
    expect(unlockCheck({ state: "not_covered", evidence, learnerAnswered: false })).toBe("no_answer");
    expect(unlockCheck({ state: "not_covered", evidence, learnerAnswered: true })).toBe("ok");
  });

  it("counts as an answer only a learner message of a few words after a tutor message", () => {
    const tutor = { role: "assistant", text: "Quick check: what does it hide?" };
    expect(learnerAnswered([{ role: "user", text: "It hides the host processes" }])).toBe(false);
    expect(learnerAnswered([tutor, { role: "user", text: "yes" }])).toBe(false);
    expect(learnerAnswered([tutor, { role: "user", text: "It hides the host processes" }])).toBe(true);
    expect(learnerAnswered([{ role: "user", text: "x y z" }, tutor])).toBe(false);
  });
});

describe("progress", () => {
  const now = new Date("2026-12-18T12:00:00Z");
  const again = (daysAgo: number) => ({
    rating: "again" as const,
    reviewedAt: new Date(now.getTime() - daysAgo * DAY),
  });

  it("learned means in rotation with every card at 21 days or more", () => {
    expect(isLearned("in_rotation", { intervals: [21, 40], reviews: [] })).toBe(true);
    expect(isLearned("in_rotation", { intervals: [21, 20], reviews: [] })).toBe(false);
    expect(isLearned("in_rotation", { intervals: [], reviews: [] })).toBe(false);
    expect(isLearned("known", { intervals: [30], reviews: [] })).toBe(false);
  });

  it("counts covered and learned concepts; known counts for both bars", () => {
    const p = progressOf([
      { state: "known", learned: false },
      { state: "in_rotation", learned: true },
      { state: "in_rotation", learned: false },
      { state: "not_covered", learned: false },
    ]);
    expect(p).toEqual({ total: 4, known: 1, inRotation: 2, learned: 1 });
    // Covered in lectures: (in rotation + known) / total; learned with cards: (learned + known) / total.
    expect((p.inRotation + p.known) / p.total).toBe(0.75);
    expect((p.learned + p.known) / p.total).toBe(0.5);
  });

  it("suggests a repeat lecture after 3 'again' ratings within 14 days", () => {
    const cards = (reviews: { rating: "again"; reviewedAt: Date }[]) => ({ intervals: [1], reviews });
    expect(isLapsing("in_rotation", cards([again(1), again(5), again(13)]), now)).toBe(true);
    expect(isLapsing("in_rotation", cards([again(1), again(5), again(15)]), now)).toBe(false);
    expect(isLapsing("not_covered", cards([again(1), again(2), again(3)]), now)).toBe(false);
  });
});

describe("pace", () => {
  it("counts days in the learner's time zone", () => {
    const now = new Date("2026-12-18T23:30:00Z");
    // Berlin (UTC+1, offset -60): already the 19th, the day started at 23:00 UTC.
    expect(learnerDayStart(now, -60).toISOString()).toBe("2026-12-18T23:00:00.000Z");
    expect(learnerDate(now, -60)).toBe("2026-12-19");
    // New York (UTC-5, offset 300): still the 18th.
    expect(learnerDayStart(now, 300).toISOString()).toBe("2026-12-18T05:00:00.000Z");
    expect(learnerDate(now, 300)).toBe("2026-12-18");
  });

  it("hints after two lectures and recommends reviewing from the third", () => {
    expect([0, 1, 2, 3, 5].map(paceLevel)).toEqual(["none", "none", "gentle", "serious", "serious"]);
  });

  it("estimates new cards from the module's average, at least the definition card", () => {
    expect(expectedCards(7, 0, 0)).toBe(7);
    expect(expectedCards(4, 30, 10)).toBe(12);
    expect(expectedCards(4, 5, 10)).toBe(4);
  });

  it("replays schedules for 14 days, with and without the lecture's new cards", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const dayStart = learnerDayStart(now, 0);
    // A card reviewed "good" twice is due in a few days; a fresh card is due today.
    const reviewed = replay(new Date("2026-12-10T10:00:00Z"), [
      { rating: "good", reviewedAt: new Date("2026-12-10T10:00:00Z") },
      { rating: "good", reviewedAt: new Date("2026-12-12T10:00:00Z") },
    ]).card;
    const days = forecastDue([reviewed, createEmptyCard(now)], 3, now, dayStart, 0);
    expect(days).toHaveLength(14);
    expect(days[0]?.date).toBe("2026-12-19");
    expect(days[13]?.date).toBe("2027-01-01");
    // Each card counts at most once a day; new cards only add.
    for (const d of days) {
      expect(d.without).toBeLessThanOrEqual(2);
      expect(d.with).toBeGreaterThanOrEqual(d.without);
      expect((d.with - d.without) % 3).toBe(0);
    }
    expect(days.some((d) => d.without > 0)).toBe(true);
    expect(days.reduce((s, d) => s + d.with - d.without, 0)).toBeGreaterThan(0);
    // Without any cards and nothing new, nothing is due.
    expect(forecastDue([], 0, now, dayStart, 0).every((d) => d.with === 0 && d.without === 0)).toBe(true);
  });
});

describe("prerequisites", () => {
  const chapter = (id: string, states: ("not_covered" | "in_rotation" | "known")[]) => ({
    id,
    number: id,
    title: `Chapter ${id}`,
    concepts: states.map((state, i) => ({ conceptId: `${id}-${i}`, label: `${id}${i}`, state })),
  });

  it("points at the earlier chapter that holds a prerequisite not covered, else the first open one", () => {
    const chapters = [
      chapter("1", ["not_covered", "in_rotation"]),
      chapter("2", ["in_rotation", "not_covered", "not_covered"]),
      chapter("3", ["not_covered"]),
    ];
    expect(findPrerequisites(chapters, 2, new Set(["2-2"]))).toEqual({
      chapterId: "2",
      chapterNumber: "2",
      chapterTitle: "Chapter 2",
      concepts: ["22", "21"],
    });
    expect(findPrerequisites(chapters, 2, new Set())?.chapterId).toBe("1");
    expect(findPrerequisites(chapters, 0, new Set())).toBeNull();
    const done = [chapter("1", ["known", "in_rotation"]), chapter("2", ["not_covered"])];
    expect(findPrerequisites(done, 1, new Set())).toBeNull();
  });
});

describe("lectures in a module that unlocks concepts", () => {
  let ctx: AiContext;
  let app: ReturnType<typeof createApp>;
  let module: ModuleDetail;
  const terms: Record<string, { termId: string; conceptId: string }> = {};

  const json = async <T>(res: Response) => (await res.json()) as T;
  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const events = async (res: Response) =>
    (await res.text())
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ChatStreamEvent);
  const say = async (sessionId: string, text: string, dictated = false) => {
    const list = await events(await send("POST", `/sessions/${sessionId}/messages`, { text, dictated }));
    const done = list.find((e) => e.type === "done");
    if (done?.type !== "done") throw new Error(JSON.stringify(list));
    return done.message;
  };
  const cardOf = (name: string) =>
    ctx.db.card.findFirstOrThrow({
      where: { moduleId: module.id, conceptId: terms[name]?.conceptId ?? "", kind: "definition" },
    });
  const stateOf = async (name: string) =>
    (await ctx.db.moduleTerm.findUniqueOrThrow({ where: { id: terms[name]?.termId ?? "" } })).state;

  beforeAll(async () => {
    ctx = withFakes(testContext(), 0);
    app = createApp(ctx, new IngestQueue(ctx));
    module = await json<ModuleDetail>(
      await send("POST", "/modules", { name: "DevOps foundations", outline: "1 Linux\n2 Containers" }),
    );
    await ctx.db.module.update({ where: { id: module.id }, data: { kind: "research", unlocking: true } });
    const add = async (chapter: number, name: string, state: "not_covered" | "known") => {
      const concept = await ctx.db.concept.create({
        data: { name, shortDefinition: `${name} in one sentence.`, lang: "en", deviceId: ctx.deviceId },
      });
      await ctx.db.conceptContext.create({
        data: {
          conceptId: concept.id,
          moduleId: module.id,
          definitionInContext: `${name} here.`,
          deviceId: ctx.deviceId,
        },
      });
      const term = await ctx.db.moduleTerm.create({
        data: {
          outlineNodeId: module.outline[chapter]?.id ?? "",
          label: name,
          conceptId: concept.id,
          goal: "long_term",
          state,
          position: Object.keys(terms).length + 1,
          deviceId: ctx.deviceId,
        },
      });
      terms[name] = { termId: term.id, conceptId: concept.id };
    };
    await add(0, "File system hierarchy", "known");
    await add(0, "Process", "not_covered");
    await add(1, "Namespace", "not_covered");
    await add(1, "cgroup", "not_covered");
    await syncDefinitionCards(ctx, module.id);
  });
  afterAll(() => ctx.db.$disconnect());

  it("starts concepts not covered, with their definition cards suspended", async () => {
    const cards = await ctx.db.card.findMany({ where: { moduleId: module.id } });
    expect(cards).toHaveLength(4);
    expect(cards.every((c) => c.status === "suspended")).toBe(true);
    module = await json<ModuleDetail>(await send("GET", `/modules/${module.id}`));
    expect(module.unlocking).toBe(true);
    expect(module.progress).toEqual({ total: 4, known: 1, inRotation: 0, learned: 0 });
    expect(module.chapters.map((c) => [c.title, c.total, c.known])).toEqual([
      ["Linux", 2, 1],
      ["Containers", 2, 0],
    ]);
    expect(module.nextChapterId).toBe(module.outline[0]?.id);
  });

  it("warns about earlier chapters not covered when a lecture starts", async () => {
    const res = await send("POST", "/sessions", {
      moduleId: module.id,
      outlineNodeId: module.outline[1]?.id,
      kind: "lecture",
    });
    expect(res.status).toBe(201);
    const session = await json<SessionDetail>(res);
    expect(session.kind).toBe("lecture");
    const plan = await json<LecturePlan>(await send("GET", `/sessions/${session.id}/lecture?tz=-60`));
    expect(plan.chapterTitle).toBe("Containers");
    expect(plan.concepts.map((c) => [c.label, c.state, c.now])).toEqual([
      ["Namespace", "not_covered", true],
      ["cgroup", "not_covered", false],
    ]);
    expect(plan.prerequisites).toMatchObject({ chapterTitle: "Linux", concepts: ["Process"] });
    expect(plan.pace).toMatchObject({ newConcepts: 2, newCards: 2, level: "none", dailyGoal: 20 });
    expect(plan.pace.forecast).toHaveLength(14);
    expect((await send("POST", "/sessions", { moduleId: module.id, kind: "lecture" })).status).toBe(400);
  });

  it("teaches, asks a check question, and proposes unlocking only with evidence", async () => {
    const session = await json<SessionDetail>(
      await send("POST", "/sessions", {
        moduleId: module.id,
        outlineNodeId: module.outline[1]?.id,
        kind: "lecture",
      }),
    );
    const first = await say(session.id, "Let's start.");
    expect(first.text).toContain("Quick check on Namespace");
    expect(first.activity.some((a) => a.tool === "propose_unlock")).toBe(false);

    const answer = await say(session.id, "It hides the host processes but does not limit memory", true);
    const proposal = answer.activity.find((a) => a.tool === "propose_unlock");
    if (proposal?.tool !== "propose_unlock") throw new Error("no proposal");
    expect(proposal).toMatchObject({ termId: terms.Namespace?.termId, concept: "Namespace", status: "open" });
    expect(proposal.evidence).toContain("hides the host processes");
    expect(proposal.definition?.before).toBe("Namespace in one sentence.");
    expect(proposal.definition?.after).not.toBe(proposal.definition?.before);
    const detail = await json<SessionDetail>(await send("GET", `/sessions/${session.id}`));
    expect(detail.messages.find((m) => m.role === "user" && m.text.startsWith("It hides"))?.dictated).toBe(
      true,
    );
    // Nothing changes before the learner confirms.
    expect(await stateOf("Namespace")).toBe("not_covered");

    const index = answer.activity.indexOf(proposal);
    const after = await json<SessionDetail>(
      await send("POST", `/sessions/${session.id}/proposals`, { messageId: answer.id, index, accept: true }),
    );
    const decided = after.messages.find((m) => m.id === answer.id)?.activity[index];
    expect(decided).toMatchObject({ status: "accepted" });
    expect(await stateOf("Namespace")).toBe("in_rotation");
    const card = await cardOf("Namespace");
    expect(card.status).toBe("active");
    expect(card.back).toBe(proposal.definition?.after);
    // Decided once.
    expect(
      (
        await send("POST", `/sessions/${session.id}/proposals`, {
          messageId: answer.id,
          index,
          accept: false,
        })
      ).status,
    ).toBe(400);

    const plan = await json<LecturePlan>(await send("GET", `/sessions/${session.id}/lecture`));
    expect(plan.concepts.find((c) => c.label === "cgroup")?.now).toBe(true);
    expect(plan.pace.unlockedToday).toBe(1);
    module = await json<ModuleDetail>(await send("GET", `/modules/${module.id}`));
    expect(module.progress).toMatchObject({ inRotation: 1, known: 1 });
    expect(module.continueLectureId).toBeNull();
  });

  it("refuses a stored proposal without evidence", async () => {
    const session = await json<SessionDetail>(
      await send("POST", "/sessions", {
        moduleId: module.id,
        outlineNodeId: module.outline[1]?.id,
        kind: "lecture",
      }),
    );
    const activity: ToolActivity[] = [
      {
        tool: "propose_unlock",
        termId: terms.cgroup?.termId ?? "",
        concept: "cgroup",
        evidence: " ",
        definition: null,
        status: "open",
      },
    ];
    const message = await ctx.db.message.create({
      data: {
        sessionId: session.id,
        role: "assistant",
        text: "",
        parts: JSON.parse(JSON.stringify({ activity })),
        deviceId: ctx.deviceId,
      },
    });
    const res = await send("POST", `/sessions/${session.id}/proposals`, {
      messageId: message.id,
      index: 0,
      accept: true,
    });
    expect(res.status).toBe(400);
    expect(await stateOf("cgroup")).toBe("not_covered");
    // "Not yet" is always possible.
    expect(
      (
        await send("POST", `/sessions/${session.id}/proposals`, {
          messageId: message.id,
          index: 0,
          accept: false,
        })
      ).status,
    ).toBe(200);
  });

  it("goes deeper with /deepen without unlocking anything", async () => {
    const session = await json<SessionDetail>(
      await send("POST", "/sessions", {
        moduleId: module.id,
        outlineNodeId: module.outline[1]?.id,
        kind: "lecture",
      }),
    );
    const list = await events(
      await send("POST", `/sessions/${session.id}/aside`, {
        mode: "deepen",
        messages: [{ role: "user", text: "How does the kernel know which namespace a process is in?" }],
      }),
    );
    const done = list.find((e) => e.type === "done");
    expect(done?.type === "done" && done.message.text).toContain("Analogy");
    expect(done?.type === "done" && done.message.activity).toEqual([]);
    expect(await ctx.db.message.count({ where: { sessionId: session.id } })).toBe(0);
  });

  it("lets the learner switch any concept by hand, in the module and the concept view", async () => {
    const id = terms.cgroup?.termId;
    await send("PATCH", `/modules/terms/${id}`, { state: "in_rotation" });
    expect((await cardOf("cgroup")).status).toBe("active");
    const concept = await json<ConceptDetail>(await send("GET", `/concepts/${terms.cgroup?.conceptId}`));
    expect(concept.contexts[0]?.rotation).toEqual({ termId: id, state: "in_rotation" });
    await send("PATCH", `/modules/terms/${id}`, { state: "not_covered" });
    expect((await cardOf("cgroup")).status).toBe("suspended");
    // "I know this": trusted, no check; the card stays suspended.
    await send("PATCH", `/modules/terms/${id}`, { state: "known" });
    expect(await stateOf("cgroup")).toBe("known");
    expect((await cardOf("cgroup")).status).toBe("suspended");
  });

  it("keeps accepted cards of a concept not covered suspended until it is unlocked", async () => {
    const card = await ctx.db.card.create({
      data: {
        status: "proposed",
        moduleId: module.id,
        conceptId: terms.Process?.conceptId,
        front: "What is a process?",
        back: "A running program.",
        lang: "en",
        deviceId: ctx.deviceId,
      },
    });
    await send("POST", `/cards/${card.id}/accept`);
    expect((await ctx.db.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("suspended");
    await send("PATCH", `/modules/terms/${terms.Process?.termId}`, { state: "in_rotation" });
    expect((await ctx.db.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe("active");
  });

  it("counts lectures per learner day", async () => {
    const now = new Date();
    const today = learnerDayStart(now, null);
    const before = await lecturesToday(ctx, today);
    expect(before).toBeGreaterThanOrEqual(1);
    // Tomorrow starts at zero again.
    expect(await lecturesToday(ctx, new Date(today.getTime() + DAY))).toBe(0);
    // A lecture whose messages are all from yesterday does not count today.
    const old = await ctx.db.session.create({
      data: { moduleId: module.id, kind: "lecture", title: "Old", deviceId: ctx.deviceId },
    });
    await ctx.db.message.create({
      data: {
        sessionId: old.id,
        role: "user",
        text: "Yesterday",
        createdAt: new Date(today.getTime() - 3600_000),
        deviceId: ctx.deviceId,
      },
    });
    expect(await lecturesToday(ctx, today)).toBe(before);
  });

  describe("a module from lecture material", () => {
    let material: ModuleDetail;
    const concepts: Record<string, { termId: string; conceptId: string }> = {};
    const states = async () => {
      const detail = await json<ModuleDetail>(await send("GET", `/modules/${material.id}`));
      return Object.fromEntries(
        detail.outline.flatMap((n) => n.terms.map((t) => [t.label, t.state] as const)),
      );
    };
    const status = async (id: string) =>
      (await ctx.db.card.findUniqueOrThrow({ where: { id }, select: { status: true } })).status;
    const definition = async (name: string) =>
      (await ctx.db.card.findFirstOrThrow({ where: { moduleId: material.id, front: name } })).id;
    const proposal = async (name: string, kind: "study" | "lecture") => {
      const session = await ctx.db.session.create({
        data: { moduleId: material.id, kind, title: kind, deviceId: ctx.deviceId },
      });
      return ctx.db.card.create({
        data: {
          status: "proposed",
          moduleId: material.id,
          conceptId: concepts[name]?.conceptId,
          sessionId: session.id,
          front: `${name}, from a ${kind} session?`,
          back: "Yes.",
          lang: "en",
          deviceId: ctx.deviceId,
        },
      });
    };

    beforeAll(async () => {
      material = await json<ModuleDetail>(
        await send("POST", "/modules", {
          name: "Rendering",
          outline: "1 Light\n- Radiance\n- Irradiance\n- Flux\n- Albedo",
        }),
      );
      for (const term of material.outline[0]?.terms ?? []) {
        const concept = await ctx.db.concept.create({
          data: {
            name: term.label,
            shortDefinition: `${term.label} defined.`,
            lang: "en",
            deviceId: ctx.deviceId,
          },
        });
        await ctx.db.moduleTerm.update({ where: { id: term.id }, data: { conceptId: concept.id } });
        await send("PATCH", `/modules/terms/${term.id}`, { goal: "long_term" });
        concepts[term.label] = { termId: term.id, conceptId: concept.id };
      }
    });

    it("starts with every concept not covered and nothing due", async () => {
      expect(material.unlocking).toBe(true);
      expect(new Set(Object.values(await states()))).toEqual(new Set(["not_covered"]));
      expect(await status(await definition("Radiance"))).toBe("suspended");
      const page = await json<{ cards: { status: string }[] }>(
        await send("GET", `/cards/page?moduleId=${material.id}&state=paused`),
      );
      expect(page.cards).toHaveLength(4);
      const queue = await json<{ cards: unknown[] }>(
        await send("GET", `/cards/queue?moduleId=${material.id}`),
      );
      expect(queue.cards).toEqual([]);
    });

    it("covers a concept by accepting a card from a study session, not from a lecture", async () => {
      const studied = await proposal("Irradiance", "study");
      const taught = await proposal("Flux", "lecture");
      await send("POST", "/cards/accept", { ids: [studied.id, taught.id] });
      expect(await states()).toMatchObject({ Irradiance: "in_rotation", Flux: "not_covered" });
      expect(await status(studied.id)).toBe("active");
      expect(await status(await definition("Irradiance"))).toBe("active");
      expect(await status(taught.id)).toBe("suspended");
    });

    it("lets a card follow the state of its new concept", async () => {
      const { id } = await json<{ id: string }>(
        await send("POST", "/cards", {
          moduleId: material.id,
          conceptId: concepts.Flux?.conceptId,
          front: "Unit of flux?",
          back: "Watt.",
        }),
      );
      expect(await status(id)).toBe("suspended");
      await send("PATCH", `/cards/${id}`, { conceptId: concepts.Irradiance?.conceptId });
      expect(await status(id)).toBe("active");
      await send("POST", "/cards/bulk", {
        action: "setConcept",
        ids: [id],
        conceptId: concepts.Flux?.conceptId,
      });
      expect(await status(id)).toBe("suspended");
      await send("POST", "/cards/bulk", { action: "setConcept", ids: [id], conceptId: null });
      expect(await status(id)).toBe("active");
    });

    it("switches unlocking off and on: concepts learned in Sokra stay in rotation", async () => {
      await send("PATCH", `/modules/${material.id}`, { unlocking: false });
      expect(new Set(Object.values(await states()))).toEqual(new Set(["in_rotation"]));
      const reviewed = await definition("Radiance");
      expect(await status(reviewed)).toBe("active");
      await send("POST", `/cards/${reviewed}/review`, { rating: "good" });
      await send("PATCH", `/modules/${material.id}`, { unlocking: true });
      expect(await states()).toEqual({
        Radiance: "in_rotation",
        Irradiance: "in_rotation",
        Flux: "not_covered",
        Albedo: "not_covered",
      });
      expect(await status(await definition("Flux"))).toBe("suspended");
    });

    it("gives merged concepts one state", async () => {
      await mergeConcepts(ctx, concepts.Radiance?.conceptId ?? "", concepts.Albedo?.conceptId ?? "", "this");
      expect(await states()).toMatchObject({ Radiance: "in_rotation", Albedo: "in_rotation" });
    });
  });
});
