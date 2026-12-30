import type {
  CardDto,
  CardOverview,
  CardPage,
  CardProposalResult,
  ModuleDetail,
  ReviewCard,
  ReviewQueue,
  SessionDetail,
} from "@sokra/shared";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { replay } from "../cards/schedule.ts";
import { retireExpired } from "../cards/store.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { testContext } from "../test/context.ts";

let ctx: ReturnType<typeof testContext>;
let app: ReturnType<typeof createApp>;
let moduleId: string;
let sessionId: string;
const prompts: string[] = [];
let answer = "";

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

function cardModel() {
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: "text", text: answer }],
        finishReason: { unified: "stop", raw: "stop" },
        usage: {
          inputTokens: { total: 2000, noCache: 2000, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 300, text: 300, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
}

beforeAll(async () => {
  ctx = testContext();
  app = createApp(ctx, new IngestQueue(ctx));
  const module = await json<ModuleDetail>(
    await send("POST", "/modules", {
      name: "Analysis II",
      outline: "1 Differentiation\n- Gradient\n- Hessian\n- Notation",
    }),
  );
  moduleId = module.id;
  // Link the terms to concepts and give them goals, as concept extraction and the learner would.
  const terms = await ctx.db.moduleTerm.findMany({ orderBy: { position: "asc" } });
  const goals = ["long_term", "until_exam", "reference"] as const;
  for (const [i, term] of terms.entries()) {
    const concept = await ctx.db.concept.create({
      data: { name: term.label, lang: "en", deviceId: ctx.deviceId },
    });
    await ctx.db.moduleTerm.update({
      where: { id: term.id },
      // Covered already, so the cards here are scheduled (states are tested in lectures.test.ts).
      data: { conceptId: concept.id, goal: goals[i] ?? null, state: "in_rotation" },
    });
  }
  const session = await json<SessionDetail>(await send("POST", "/sessions", { moduleId }));
  sessionId = session.id;
  for (const [role, text] of [
    ["user", "Why does the gradient point uphill?"],
    ["assistant", "Because the directional derivative is $\\nabla f \\cdot v$."],
  ] as const)
    await ctx.db.message.create({ data: { sessionId, role, text, deviceId: ctx.deviceId } });
  ctx.model = () => cardModel();
});
afterAll(() => ctx.db.$disconnect());

describe("FSRS replay", () => {
  it("schedules from the review log", () => {
    const start = new Date("2026-12-01T08:00:00Z");
    const fresh = replay(start, []);
    expect(fresh.card.due).toEqual(start);
    const good = replay(start, [
      { rating: "good", reviewedAt: new Date("2026-12-01T08:00:00Z") },
      { rating: "good", reviewedAt: new Date("2026-12-01T08:15:00Z") },
    ]);
    expect(good.card.reps).toBe(2);
    expect(good.card.due.getTime()).toBeGreaterThan(new Date("2026-12-02T00:00:00Z").getTime());
    // Order in the log does not matter: events from several devices are merged by time.
    const shuffled = replay(start, [
      { rating: "good", reviewedAt: new Date("2026-12-01T08:15:00Z") },
      { rating: "good", reviewedAt: new Date("2026-12-01T08:00:00Z") },
    ]);
    expect(shuffled.card.due).toEqual(good.card.due);
  });
});

describe("card proposals", () => {
  it("needs a model", async () => {
    const res = await send("POST", "/cards/propose", { sessionId });
    expect(res.status).toBe(400);
    ctx.settings.update((s) => {
      s.models.chat = "anthropic:claude-sonnet-5-5";
    });
  });

  it("stores the model's cards as proposals, bound to concepts, without reference concepts", async () => {
    answer = JSON.stringify({
      lang: "en",
      cards: [
        {
          front: "Why does $-\\nabla f$ point downhill?",
          back: "Directional derivative.",
          concept: "gradient",
        },
        { front: "What is the Hessian?", back: "Matrix of second derivatives.", concept: "Hessian" },
        { front: "How is the gradient written?", back: "$\\nabla f$", concept: "Notation" },
        { front: "What is the Hessian?", back: "Duplicate.", concept: "Hessian" },
        { front: "", back: "No front.", concept: null },
        // Malformed entries are dropped one by one; the sound cards still count.
        { front: 42, back: "Not a question." },
        "not a card",
      ],
    });
    const res = await send("POST", "/cards/propose", { sessionId });
    expect(res.status).toBe(200);
    expect(await json<CardProposalResult>(res)).toEqual({ proposed: 2 });
    expect(prompts[0]).toContain("Why does the gradient point uphill?");
    expect(prompts[0]).toContain("No cards:\\n- Notation");

    const cards = await json<CardDto[]>(await send("GET", `/cards?sessionId=${sessionId}`));
    expect(cards.map((c) => [c.status, c.conceptName, c.goal])).toEqual([
      ["proposed", "Gradient", "long_term"],
      ["proposed", "Hessian", "until_exam"],
    ]);
    expect(cards[0]?.front).toBe("Why does $-\\nabla f$ point downhill?");
    expect(await ctx.db.usageLog.count({ where: { purpose: "cards" } })).toBe(1);

    // Asking again does not repeat cards that exist.
    expect(await json<CardProposalResult>(await send("POST", "/cards/propose", { sessionId }))).toEqual({
      proposed: 0,
    });
    expect(prompts[1]).toContain("Existing cards:\\n- What is the Hessian?");
  });

  it("proposals are not learned until accepted; dismissed ones stay out", async () => {
    let overview = await json<CardOverview>(await send("GET", "/cards/overview"));
    expect(overview).toMatchObject({ due: 0, proposals: 2 });
    expect(overview.proposalSessions).toEqual([
      { sessionId, title: "Analysis II", moduleName: "Analysis II", count: 2 },
    ]);
    const [first, second] = await json<CardDto[]>(await send("GET", `/cards?sessionId=${sessionId}`));
    expect((await send("POST", `/cards/${second?.id}/dismiss`)).status).toBe(204);
    const edited = await json<CardDto>(
      await send("PATCH", `/cards/${first?.id}`, {
        back: "Because $\\nabla f \\cdot v$ is largest along it.",
      }),
    );
    expect(edited.back).toContain("largest");
    expect((await send("POST", "/cards/accept", { ids: [first?.id] })).status).toBe(204);

    overview = await json<CardOverview>(await send("GET", "/cards/overview"));
    expect(overview).toMatchObject({ due: 1, dueNew: 1, proposals: 0 });
    expect(overview.modules[0]).toMatchObject({ moduleName: "Analysis II", cards: 1, due: 1 });
    expect(await json<CardDto[]>(await send("GET", `/cards?status=dismissed`))).toHaveLength(1);
  });

  it("reads cards when the model adds prose after its JSON, and reports an answer it cannot read", async () => {
    ctx.settings.update((s) => {
      s.models.chat = "anthropic:claude-sonnet-5-5";
    });
    answer = `\`\`\`json
{"lang":"en","cards":[{"front":"What is a saddle point?","back":"A critical point that is no extremum.","concept":"Hessian","source":null}]}
\`\`\`

Checked: the Hessian's second derivatives give $\\frac{1{,}5}{2}$ and the determinant is negative.`;
    expect(await json<CardProposalResult>(await send("POST", "/cards/propose", { sessionId }))).toEqual({
      proposed: 1,
    });

    answer = "I could not find anything worth a card in this session.";
    const res = await send("POST", "/cards/propose", { sessionId });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toBe("unreadable_answer");
  });
});

describe("review", () => {
  let cardId: string;

  it("adds cards by hand and quizzes due cards with interval previews", async () => {
    const res = await send("POST", "/cards", { moduleId, front: "Define $f'$", back: "The derivative." });
    expect(res.status).toBe(201);
    cardId = (await json<CardDto>(res)).id;
    const queue = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${moduleId}`));
    expect(queue.cards).toHaveLength(2);
    const card = queue.cards.find((c) => c.id === cardId);
    expect(card?.schedule.phase).toBe("new");
    expect(new Date(card?.next.again ?? 0).getTime()).toBeLessThan(new Date(card?.next.easy ?? 0).getTime());
  });

  it("appends review events and reschedules", async () => {
    const res = await send("POST", `/cards/${cardId}/review`, { rating: "easy", durationMs: 4000 });
    expect(res.status).toBe(200);
    const card = await json<CardDto>(res);
    expect(card.schedule).toMatchObject({ phase: "review", reps: 1, lastRating: "easy" });
    expect(new Date(card.schedule.due).getTime()).toBeGreaterThan(Date.now() + 24 * 3600 * 1000);
    const queue = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${moduleId}`));
    expect(queue.cards.map((c) => c.id)).not.toContain(cardId);
    expect((await json<CardOverview>(await send("GET", "/cards/overview"))).reviewsToday).toBe(1);
    expect((await send("POST", `/cards/${cardId}/review`, { rating: "great" })).status).toBe(400);
  });

  it("says when a card in a learning step comes back, and what each rating does then", async () => {
    const added = await json<CardDto>(await send("POST", "/cards", { moduleId, front: "Q", back: "A" }));
    const rated = await json<ReviewCard>(
      await send("POST", `/cards/${added.id}/review`, { rating: "again" }),
    );
    expect(rated.schedule.phase).toBe("learning");
    expect(rated.dueInMs).toBeGreaterThan(50_000);
    expect(rated.dueInMs).toBeLessThanOrEqual(60_000);
    expect(rated.nextFrom).toBe(rated.schedule.due);
    expect(new Date(rated.next.again).getTime() - new Date(rated.nextFrom).getTime()).toBe(60_000);
    const queue = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${moduleId}`));
    expect(queue.cards.map((c) => c.id)).not.toContain(added.id);
    // Not within the last minute of the day, when it comes due tomorrow.
    if (new Date(rated.schedule.due).getDate() === new Date().getDate())
      expect(queue.later.map((c) => c.id)).toContain(added.id);
    await send("DELETE", `/cards/${added.id}`);
  });

  it("retires until-exam cards after the exam and brings them back when the date moves", async () => {
    const hessian = await ctx.db.concept.findFirstOrThrow({ where: { name: "Hessian" } });
    const card = await json<CardDto>(
      await send("POST", "/cards", {
        moduleId,
        front: "Hessian?",
        back: "Second derivatives.",
        conceptId: hessian.id,
      }),
    );
    expect(card.goal).toBe("until_exam");
    await ctx.db.module.update({ where: { id: moduleId }, data: { examDate: new Date("2026-01-10") } });
    await retireExpired(ctx, new Date("2026-01-10T20:00:00"));
    expect((await ctx.db.card.findUniqueOrThrow({ where: { id: card.id } })).retiredAt).toBeNull();
    await retireExpired(ctx, new Date("2026-01-12T08:00:00"));
    expect((await ctx.db.card.findUniqueOrThrow({ where: { id: card.id } })).retiredAt).not.toBeNull();
    const queue = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${moduleId}`));
    expect(queue.cards.map((c) => c.id)).not.toContain(card.id);

    await ctx.db.module.update({ where: { id: moduleId }, data: { examDate: new Date("2099-01-10") } });
    const back = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${moduleId}`));
    expect(back.cards.map((c) => c.id)).toContain(card.id);
  });

  it("deletes cards softly", async () => {
    expect((await send("DELETE", `/cards/${cardId}`)).status).toBe(204);
    expect((await send("GET", `/cards/queue`)).status).toBe(200);
    const all = await json<CardDto[]>(await send("GET", "/cards"));
    expect(all.map((c) => c.id)).not.toContain(cardId);
    expect(await ctx.db.reviewEvent.count({ where: { cardId } })).toBe(1);
  });
});

describe("card list", () => {
  const ids: string[] = [];

  beforeAll(async () => {
    const concepts = await ctx.db.concept.findMany({ orderBy: { createdAt: "asc" } });
    for (const [i, front] of ["Schrödinger equation", "Gradient direction", "Hessian test"].entries()) {
      const card = await json<CardDto>(
        await send("POST", "/cards", {
          moduleId,
          front,
          back: `Answer ${i}`,
          conceptId: concepts[0]?.id,
        }),
      );
      ids.push(card.id);
    }
  });

  it("searches, filters by state and concept, sorts and pages", async () => {
    const found = await json<CardPage>(await send("GET", `/cards/page?moduleId=${moduleId}&q=schrodinger`));
    expect(found.cards.map((c) => c.front)).toEqual(["Schrödinger equation"]);
    expect(found.total).toBe(1);

    const alpha = await json<CardPage>(
      await send("GET", `/cards/page?moduleId=${moduleId}&state=new&sort=alpha&q=e&limit=2`),
    );
    expect(alpha.cards.map((c) => c.front)).toEqual(["Gradient direction", "Hessian test"]);
    expect(alpha.total).toBeGreaterThanOrEqual(3);

    const next = await json<CardPage>(
      await send("GET", `/cards/page?moduleId=${moduleId}&state=new&sort=alpha&q=e&limit=2&offset=2`),
    );
    expect(next.cards[0]?.front).not.toBe("Hessian test");

    const conceptId = alpha.cards[0]?.conceptId ?? "";
    const facet = alpha.facets.concepts.find((c) => c.id === conceptId);
    expect(facet?.count).toBeGreaterThanOrEqual(3);
    const byConcept = await json<CardPage>(
      await send("GET", `/cards/page?moduleId=${moduleId}&conceptId=${conceptId}`),
    );
    expect(byConcept.total).toBe(facet?.count);

    expect((await send("GET", "/cards/page?state=nope")).status).toBe(400);
  });

  it("resets the schedule but keeps the review log", async () => {
    const id = ids[1] ?? "";
    await send("POST", `/cards/${id}/review`, { rating: "good" });
    const reviewed = await json<CardPage>(
      await send("GET", `/cards/page?moduleId=${moduleId}&q=gradient direction`),
    );
    expect(reviewed.cards[0]?.schedule.phase).not.toBe("new");
    expect((await send("POST", "/cards/bulk", { action: "resetSchedule", ids: [id] })).status).toBe(204);
    const reset = await json<CardPage>(
      await send("GET", `/cards/page?moduleId=${moduleId}&q=gradient direction`),
    );
    expect(reset.cards[0]?.schedule.phase).toBe("new");
    expect(await ctx.db.reviewEvent.count({ where: { cardId: id } })).toBe(1);
  });

  it("sets the concept, moves to another module and deletes in bulk", async () => {
    const other = await json<ModuleDetail>(await send("POST", "/modules", { name: "Linear Algebra" }));
    const target = ids.slice(0, 2);
    expect(
      (await send("POST", "/cards/bulk", { action: "setConcept", ids: target, conceptId: null })).status,
    ).toBe(204);
    expect(
      (await send("POST", "/cards/bulk", { action: "moveModule", ids: target, moduleId: other.id })).status,
    ).toBe(204);
    const moved = await json<CardPage>(await send("GET", `/cards/page?moduleId=${other.id}`));
    expect(moved.cards.map((c) => [c.moduleName, c.conceptId])).toEqual([
      ["Linear Algebra", null],
      ["Linear Algebra", null],
    ]);
    expect(
      (await send("POST", "/cards/bulk", { action: "moveModule", ids: target, moduleId: "nope" })).status,
    ).toBe(404);
    expect((await send("POST", "/cards/bulk", { action: "delete", ids })).status).toBe(204);
    expect((await json<CardPage>(await send("GET", `/cards/page?moduleId=${other.id}`))).total).toBe(0);
    expect((await send("POST", "/cards/bulk", { action: "explode", ids })).status).toBe(400);
  });
});
