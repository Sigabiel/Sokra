import type {
  CardDto,
  CardOverview,
  ConceptDetail,
  ModuleDetail,
  ModuleSummary,
  ResearchModuleInput,
  ResearchModuleResult,
  ResearchPlan,
  ResearchRunDetail,
  ResearchRunSummary,
  ReviewQueue,
  StreakDto,
} from "@sokra/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeClaim, withFakes } from "../ai/fake.ts";
import type { AiContext } from "../ai/run.ts";
import { createApp } from "../app.ts";
import { ConceptExtractor } from "../concepts/extract.ts";
import { IngestQueue } from "../ingest/queue.ts";
import { ensureSearchIndex } from "../ingest/search.ts";
import { testContext } from "../test/context.ts";
import { quoteSupported } from "./agents.ts";
import { briefComplete, EMPTY_BRIEF, mergeBrief, readBrief } from "./brief.ts";
import { enoughSources, ResearchRunner } from "./runner.ts";

let ctx: AiContext;
let app: ReturnType<typeof createApp>;
let runner: ResearchRunner;

const json = async <T>(res: Response) => (await res.json()) as T;
const send = (method: string, path: string, body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  ctx = withFakes(testContext(), 0);
  await ensureSearchIndex(ctx.db);
  runner = new ResearchRunner(ctx);
  app = createApp(ctx, new IngestQueue(ctx), new ConceptExtractor(ctx), {}, runner);
});
afterAll(() => ctx.db.$disconnect());

describe("research brief", () => {
  it("merges updates, lists replace, and knows when it is complete", () => {
    let brief = mergeBrief(EMPTY_BRIEF, { topic: "DevOps", known: ["Git", "Bash"] });
    expect(briefComplete(brief)).toBe(false);
    brief = mergeBrief(brief, { goal: "Junior DevOps role", depth: "working", known: ["Git"] });
    expect(brief.known).toEqual(["Git"]);
    expect(briefComplete(brief)).toBe(false);
    brief = mergeBrief(brief, { inScope: ["Containers"] });
    expect(briefComplete(brief)).toBe(true);
  });

  it("reads stored JSON tolerantly", () => {
    expect(readBrief({ topic: "X", depth: "nonsense" })).toEqual(EMPTY_BRIEF);
    expect(readBrief({ topic: "X" }).topic).toBe("X");
  });
});

describe("sources", () => {
  it("accepts quotes found in the section, ignoring Markdown and spacing", () => {
    const text = "A **container image** is a read-only   template made of stacked layers.";
    expect(quoteSupported("container image is a read-only template", text)).toBe(true);
    expect(quoteSupported("a container image is mutable and shared by all hosts", text)).toBe(false);
  });

  it("needs one primary or two reference sources from different sites", () => {
    const s = (site: string, trust: "primary" | "reference" | "unrated") => ({
      sectionId: site,
      documentId: site,
      url: `https://${site}`,
      site,
      title: site,
      trust,
      quote: "q",
    });
    expect(enoughSources([s("a.edu", "primary")])).toBe(true);
    expect(enoughSources([s("wikipedia.org", "reference")])).toBe(false);
    expect(enoughSources([s("wikipedia.org", "reference"), s("martinfowler.com", "reference")])).toBe(true);
  });
});

describe("interview and research run", () => {
  let run: ResearchRunDetail;

  it("creates a research interview with an empty brief", async () => {
    const res = await send("POST", "/research", { topic: "DevOps" });
    expect(res.status).toBe(201);
    run = await json<ResearchRunDetail>(res);
    expect(run).toMatchObject({ status: "interview", briefComplete: false, searchReady: true, messages: [] });
    expect(run.brief.topic).toBe("DevOps");
  });

  it("fills the brief through the interview agent's tool calls, with depth choices", async () => {
    run = await json<ResearchRunDetail>(
      await send("POST", `/research/${run.id}/messages`, {
        text: "I use Git and Bash daily. I want a DevOps job.",
      }),
    );
    expect(run.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(run.messages[1]?.choices?.kind).toBe("depth");
    expect(run.brief.known).toEqual(["Git", "Bash"]);
    expect(run.brief.goal).toContain("DevOps job");
    expect(run.briefComplete).toBe(false);
  });

  it("pushes back on a scope that is too big and proposes a first module", async () => {
    run = await json<ResearchRunDetail>(
      await send("POST", `/research/${run.id}/messages`, {
        text: "Working knowledge, and everything please.",
      }),
    );
    const answer = run.messages.at(-1);
    expect(answer?.pushback).toContain("about 20 chapters");
    expect(answer?.choices?.kind).toBe("scope");
    expect(answer?.choices?.options[0]?.recommended).toBe(true);
    expect(run.brief.depth).toBe("working");
  });

  it("completes the brief and estimates the size", async () => {
    run = await json<ResearchRunDetail>(
      await send("POST", `/research/${run.id}/messages`, { text: "Okay, foundations first." }),
    );
    expect(run.briefComplete).toBe(true);
    expect(run.brief.topic).toBe("DevOps foundations");
    expect(run.brief.later.length).toBeGreaterThan(0);
    expect(run.estimate.chapters).toEqual({ min: 4, max: 5 });
    expect(run.estimate.minutes).toEqual({ min: 20, max: 40 });
  });

  it("lets the learner edit the brief", async () => {
    run = await json<ResearchRunDetail>(
      await send("PATCH", `/research/${run.id}/brief`, { inScope: ["Core ideas", "Tools and setup"] }),
    );
    expect(run.brief.inScope).toEqual(["Core ideas", "Tools and setup"]);
    expect((await send("PATCH", `/research/${run.id}/brief`, { depth: "deep" })).status).toBe(400);
  });

  it("does not hand out a plan before the run is done", async () => {
    expect((await send("GET", `/research/${run.id}/plan`)).status).toBe(409);
  });

  it("starts the research: a research module, then plan, researchers, writers and a check", async () => {
    const started = await json<ResearchRunDetail>(await send("POST", `/research/${run.id}/start`));
    expect(started.moduleId).toBeTruthy();
    expect(["queued", "running"]).toContain(started.status);
    expect((await send("POST", `/research/${run.id}/messages`, { text: "more" })).status).toBe(409);
    await runner.idle();

    run = await json<ResearchRunDetail>(await send("GET", `/research/${run.id}`));
    expect(run).toMatchObject({ status: "done", progress: 100, chapters: 2, seen: false, error: null });
    expect(run.tasks.filter((t) => t.role === "researcher").map((t) => [t.title, t.status])).toEqual([
      ["Core ideas", "done"],
      ["Tools and setup", "done"],
    ]);
    expect(run.tasks.filter((t) => t.role === "writer")).toHaveLength(2);
    expect(run.tasks.find((t) => t.role === "verifier")?.status).toBe("done");
    // Two pages kept per topic, the listicle rejected with its reason.
    expect(run.sourcesKept).toBe(4);
    expect(run.sourcesRejected).toBe(2);
    const rejected = run.pages.find((p) => !p.kept);
    expect(rejected?.reason).toContain("listicle");
    const researcher = run.tasks.find((t) => t.role === "researcher");
    expect(researcher).toMatchObject({ pagesRead: 3, pagesKept: 2, activityKind: "done" });
    expect(researcher?.trail.map((t) => t.kept).sort()).toEqual([false, true, true]);

    const modules = await json<ModuleSummary[]>(await send("GET", "/modules"));
    expect(modules.find((m) => m.id === run.moduleId)).toMatchObject({
      kind: "research",
      name: "DevOps foundations",
    });
    const docs = await ctx.db.document.findMany({ where: { moduleId: run.moduleId ?? "" } });
    expect(docs.every((d) => d.kind === "web" && d.status === "ready")).toBe(true);
    expect(docs).toHaveLength(4);
    expect(await ctx.db.usageLog.count({ where: { purpose: "research" } })).toBeGreaterThan(5);
  });

  it("stores the plan: chapters with concepts, each with checked sources", async () => {
    const plan = await json<ResearchPlan>(await send("GET", `/research/${run.id}/plan`));
    expect(plan.chapters.map((c) => c.title)).toEqual(["Core ideas", "Tools and setup"]);
    const concept = plan.chapters[0]?.concepts[0];
    expect(concept?.name).toBe("Core ideas fundamentals");
    expect(concept?.sources).toHaveLength(2);
    expect(concept?.sources[0]?.quote).toBe(fakeClaim("Core ideas fundamentals", "Core ideas"));
    expect(concept?.sources.map((s) => s.trust)).toContain("primary");
    expect(plan.chapters[0]?.concepts[1]?.relations).toEqual([
      { type: "prerequisite", target: "Core ideas fundamentals" },
    ]);
    // Every cited section belongs to a saved page of the module.
    const ids = plan.chapters.flatMap((c) => c.concepts.flatMap((x) => x.sources.map((s) => s.sectionId)));
    const sections = await ctx.db.section.findMany({
      where: { id: { in: ids } },
      include: { document: true },
    });
    expect(new Set(sections.map((s) => s.document.moduleId))).toEqual(new Set([run.moduleId]));
  });

  it("turns the reviewed plan into the module: chapters, concepts, sources, known concepts", async () => {
    const plan = await json<ResearchPlan>(await send("GET", `/research/${run.id}/plan`));
    const [first, second] = plan.chapters;
    if (!first || !second) throw new Error("plan has two chapters");
    // The learner swaps the chapters, renames one, removes a concept, marks one as known and keeps
    // "Git" from the interview as a known concept without a chapter of the plan.
    const input: ResearchModuleInput = {
      chapters: [
        {
          title: "Tooling",
          concepts: second.concepts.map((c, i) => ({
            ref: { chapter: 1, concept: i },
            name: c.name,
            known: false,
          })),
        },
        {
          title: first.title,
          concepts: [
            { ref: { chapter: 0, concept: 0 }, name: first.concepts[0]?.name ?? "", known: true },
            { ref: { chapter: 0, concept: 1 }, name: "Workflow basics", known: false },
          ],
        },
        { title: "What you already know", concepts: [{ ref: null, name: "Git", known: true }] },
      ],
    };
    const res = await send("POST", `/research/${run.id}/module`, input);
    expect(res.status).toBe(200);
    const result = await json<ResearchModuleResult>(res);
    const conceptCount = second.concepts.length + 3;
    expect(result).toEqual({ moduleId: run.moduleId, chapters: 3, concepts: conceptCount, known: 2 });

    const module = await json<ModuleDetail>(await send("GET", `/modules/${run.moduleId}`));
    expect(module.outline.map((n) => n.title)).toEqual(["Tooling", "Core ideas", "What you already know"]);
    const core = module.outline[1];
    expect(core?.terms.map((t) => [t.label, t.state, t.goal])).toEqual([
      ["Core ideas fundamentals", "known", "long_term"],
      ["Workflow basics", "not_covered", "long_term"],
    ]);
    // Sources with their quote, on the concept and (all of them) on the chapter.
    const term = core?.terms[0];
    expect(term?.definition).toBeTruthy();
    expect(term?.sources).toHaveLength(2);
    expect(term?.sources.map((s) => s.quote)).toContain(fakeClaim("Core ideas fundamentals", "Core ideas"));
    expect(term?.sources[0]?.site).toBeTruthy();
    expect(core?.sources.length).toBeGreaterThanOrEqual(2);
    expect(module.outline[2]?.sources).toEqual([]);

    // The concept view shows the same sources with the quote.
    const concept = await json<ConceptDetail>(await send("GET", `/concepts/${term?.conceptId}`));
    const context = concept.contexts.find((c) => c.moduleId === run.moduleId);
    expect(context?.sources.map((s) => s.quote)).toContain(
      fakeClaim("Core ideas fundamentals", "Core ideas"),
    );
    // A renamed concept keeps the plan's name as an alias; relations come along.
    const renamed = await json<ConceptDetail>(await send("GET", `/concepts/${core?.terms[1]?.conceptId}`));
    expect(renamed.aliases).toContain(first.concepts[1]?.name);
    expect(renamed.relations.map((r) => r.concept.name)).toContain("Core ideas fundamentals");

    // One definition card per concept, the one without a definition has none. All of them are
    // suspended: known concepts for good, the others until a lecture unlocks them.
    const cards = await ctx.db.card.findMany({ where: { moduleId: run.moduleId, kind: "definition" } });
    expect(cards).toHaveLength(conceptCount - 1);
    expect(cards.every((c) => c.status === "suspended")).toBe(true);
    expect(module.unlocking).toBe(true);
    expect(module.progress).toEqual({ total: conceptCount, known: 2, inRotation: 0, learned: 0 });
    expect(module.nextChapterId).toBe(module.outline[0]?.id);

    // Unlocking a concept by hand activates its definition card.
    const workflow = core?.terms[1];
    await send("PATCH", `/modules/terms/${workflow?.id}`, { state: "in_rotation" });
    const unlocked = await ctx.db.card.findFirstOrThrow({
      where: { moduleId: run.moduleId, conceptId: workflow?.conceptId ?? "" },
    });
    expect(unlocked.status).toBe("active");
  });

  it("keeps suspended cards out of the review queue, due counts and the concept list", async () => {
    const queue = await json<ReviewQueue>(await send("GET", `/cards/queue?moduleId=${run.moduleId}`));
    expect(queue.cards.map((c) => c.front)).not.toContain("Core ideas fundamentals");
    expect(queue.cards.every((c) => c.status === "active")).toBe(true);
    const active = await ctx.db.card.count({ where: { moduleId: run.moduleId, status: "active" } });
    expect(queue.cards).toHaveLength(active);
    const overview = await json<CardOverview>(await send("GET", "/cards/overview"));
    expect(overview.modules.find((m) => m.moduleId === run.moduleId)?.cards).toBe(active);
    const list = await json<CardDto[]>(await send("GET", `/cards?moduleId=${run.moduleId}`));
    expect(list.some((c) => c.status === "suspended")).toBe(false);
    const streak = await json<StreakDto>(await send("GET", "/streak"));
    expect(streak.goal.due).toBe(overview.due);
  });

  it("creates the module once: a second request changes nothing", async () => {
    const before = {
      nodes: await ctx.db.moduleOutlineNode.count({ where: { moduleId: run.moduleId ?? "" } }),
      cards: await ctx.db.card.count({ where: { moduleId: run.moduleId } }),
      concepts: await ctx.db.concept.count(),
    };
    // A deleted definition card is not made again either.
    const card = await ctx.db.card.findFirstOrThrow({ where: { moduleId: run.moduleId, status: "active" } });
    await send("DELETE", `/cards/${card.id}`);
    const again = await send("POST", `/research/${run.id}/module`, {
      chapters: [{ title: "Something else", concepts: [{ ref: null, name: "Other", known: false }] }],
    });
    expect(again.status).toBe(200);
    expect(await json<ResearchModuleResult>(again)).toMatchObject({ chapters: 3 });
    expect(await ctx.db.moduleOutlineNode.count({ where: { moduleId: run.moduleId ?? "" } })).toBe(
      before.nodes,
    );
    expect(await ctx.db.card.count({ where: { moduleId: run.moduleId } })).toBe(before.cards);
    expect(await ctx.db.concept.count()).toBe(before.concepts);
    expect(await ctx.db.card.findUnique({ where: { id: card.id } })).toMatchObject({
      deletedAt: expect.any(Date),
    });
    const detail = await json<ResearchRunDetail>(await send("GET", `/research/${run.id}`));
    expect(detail.appliedAt).toBeTruthy();
  });

  it("refuses references outside the plan", async () => {
    const created = await json<ResearchRunDetail>(await send("POST", "/research", { topic: "Elsewhere" }));
    const res = await send("POST", `/research/${created.id}/module`, {
      chapters: [{ title: "A", concepts: [{ ref: null, name: "B", known: false }] }],
    });
    expect(res.status).toBe(409);
    expect((await send("POST", `/research/${run.id}/module`, { chapters: [] })).status).toBe(400);
    await send("DELETE", `/research/${created.id}`);
  });

  it("lists runs and marks the notification seen", async () => {
    let list = await json<ResearchRunSummary[]>(await send("GET", "/research"));
    expect(list[0]).toMatchObject({ id: run.id, status: "done", seen: false });
    expect((await send("POST", `/research/${run.id}/seen`)).status).toBe(204);
    list = await json<ResearchRunSummary[]>(await send("GET", "/research"));
    expect(list[0]?.seen).toBe(true);
  });

  it("keeps the interview out of the sessions list", async () => {
    const sessions = await json<unknown[]>(await send("GET", "/sessions"));
    expect(sessions).toEqual([]);
  });
});

describe("stopping and the budget", () => {
  it("stops a run at its budget and resumes it with more", async () => {
    const created = await json<ResearchRunDetail>(await send("POST", "/research", { topic: "Networking" }));
    await send("PATCH", `/research/${created.id}/brief`, {
      goal: "Understand networks",
      depth: "overview",
      inScope: ["Subnets"],
      budgetUsd: 0.1,
    });
    // The fake model has no price; give every call a cost so the budget runs out.
    ctx.prices.get = () => ({ inputPerMTok: 100, outputPerMTok: 100 });
    await send("POST", `/research/${created.id}/start`);
    await runner.idle();
    let run = await json<ResearchRunDetail>(await send("GET", `/research/${created.id}`));
    expect(run).toMatchObject({ status: "stopped", error: "budget" });
    expect(run.costUsd).toBeGreaterThanOrEqual(0.1);

    ctx.prices.get = () => null;
    run = await json<ResearchRunDetail>(
      await send("POST", `/research/${created.id}/resume`, { budgetUsd: 50 }),
    );
    await runner.idle();
    run = await json<ResearchRunDetail>(await send("GET", `/research/${created.id}`));
    expect(run).toMatchObject({ status: "done", budgetUsd: 50 });
  });

  it("refuses to start an incomplete brief", async () => {
    const created = await json<ResearchRunDetail>(await send("POST", "/research", { topic: "Rust" }));
    const res = await send("POST", `/research/${created.id}/start`);
    expect(res.status).toBe(400);
    expect(await json<{ error: string }>(res)).toEqual({ error: "brief_incomplete" });
  });
});
