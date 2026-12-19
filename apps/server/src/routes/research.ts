import type {
  ApiError,
  ResearchActivityKind,
  ResearchModuleResult,
  ResearchPageDto,
  ResearchPlan,
  ResearchRunDetail,
  ResearchRunSummary,
  ResearchTaskDto,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { ProviderError } from "../ai/providers.ts";
import type { AiContext } from "../ai/run.ts";
import type { ResearchPage, ResearchRun, ResearchTask } from "../generated/prisma/client.ts";
import { createResearchModule, PlanError, researchModuleInput } from "../research/apply.ts";
import { briefComplete, briefPatch, budgetFor, estimate, mergeBrief, readBrief } from "../research/brief.ts";
import { historyMessages, interviewMessageDto, runInterviewTurn } from "../research/interview.ts";
import type { ResearchRunner } from "../research/runner.ts";
import { webTools } from "../web/tools.ts";

const LIVE = { deletedAt: null } as const;
const PAGES_SHOWN = 60;

const createInput = z.object({ topic: z.string().trim().min(1).max(120) });
const messageInput = z.object({ text: z.string().trim().min(1).max(20_000) });
const resumeInput = z.object({ budgetUsd: z.number().min(0.1).max(500).optional() });

class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    code: string,
  ) {
    super(code);
  }
}

function fail(c: Context, error: unknown) {
  if (error instanceof HttpError) return c.json<ApiError>({ error: error.message }, error.status);
  if (error instanceof PlanError)
    return c.json<ApiError>({ error: error.message }, error.message === "plan_not_ready" ? 409 : 400);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  if (error instanceof ProviderError)
    return c.json<ApiError & { message: string }>({ error: error.code, message: error.message }, 400);
  throw error;
}

/** 0–100 from the phase and how many agents of it are done. */
function progressOf(run: ResearchRun, tasks: ResearchTask[]): number {
  if (run.status === "done") return 100;
  const share = (role: ResearchTask["role"]) => {
    const of = tasks.filter((t) => t.role === role);
    return of.length ? of.filter((t) => t.status === "done" || t.status === "failed").length / of.length : 0;
  };
  switch (run.phase) {
    case "plan":
      return 5;
    case "explore":
      return Math.round(10 + 50 * share("researcher"));
    case "outline":
      return 62;
    case "concepts":
      return Math.round(65 + 20 * share("writer"));
    case "hunt":
      return Math.round(86 + 7 * share("hunter"));
    case "check":
      return 94;
    default:
      return 0;
  }
}

function summaryOf(run: ResearchRun, tasks: ResearchTask[], counts: { kept: number; rejected: number }) {
  const brief = readBrief(run.brief);
  const plan = run.plan as ResearchPlan | null;
  const summary: ResearchRunSummary = {
    id: run.id,
    topic: brief.topic,
    moduleId: run.moduleId,
    status: run.status,
    phase: run.phase,
    progress: progressOf(run, tasks),
    costUsd: run.costUsd,
    budgetUsd: run.budgetUsd,
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    seen: run.seenAt !== null,
    appliedAt: run.appliedAt?.toISOString() ?? null,
    chapters: plan ? plan.chapters.length : tasks.filter((t) => t.role === "researcher").length,
    concepts: plan ? plan.chapters.reduce((n, ch) => n + ch.concepts.length, 0) : 0,
    sourcesKept: counts.kept,
    sourcesRejected: counts.rejected,
    error: run.error,
  };
  return summary;
}

function taskDto(task: ResearchTask, pages: ResearchPage[]): ResearchTaskDto {
  return {
    id: task.id,
    role: task.role,
    title: task.title,
    status: task.status,
    activity: task.activity,
    activityKind: (task.activityKind as ResearchActivityKind | null) ?? null,
    activityUrl: task.activityUrl,
    pagesRead: task.pagesRead,
    pagesKept: task.pagesKept,
    trail: pages
      .filter((p) => p.taskId === task.id)
      .map((p) => ({ site: p.site, kept: p.kept, trust: p.trust })),
  };
}

export function researchRoutes(ctx: AiContext, runner: ResearchRunner) {
  const { db, deviceId } = ctx;

  async function load(id: string) {
    const run = await db.researchRun.findFirst({ where: { id, ...LIVE } });
    if (!run) throw new HttpError(404, "research_not_found");
    return run;
  }

  async function counts(runId: string) {
    const [kept, rejected] = await Promise.all([
      db.researchPage.count({ where: { runId, kept: true } }),
      db.researchPage.count({ where: { runId, kept: false } }),
    ]);
    return { kept, rejected };
  }

  async function detail(id: string): Promise<ResearchRunDetail> {
    const run = await load(id);
    const [tasks, pages, messages, pageCounts] = await Promise.all([
      db.researchTask.findMany({ where: { runId: id }, orderBy: [{ role: "asc" }, { position: "asc" }] }),
      db.researchPage.findMany({ where: { runId: id }, orderBy: { createdAt: "asc" } }),
      db.message.findMany({ where: { sessionId: run.sessionId, ...LIVE }, orderBy: { createdAt: "asc" } }),
      counts(id),
    ]);
    const brief = readBrief(run.brief);
    const topicOf = new Map(tasks.map((t) => [t.id, t.title]));
    return {
      ...summaryOf(run, tasks, pageCounts),
      brief,
      briefComplete: briefComplete(brief),
      estimate: estimate(ctx, brief),
      messages: messages.map(interviewMessageDto),
      tasks: tasks.map((t) => taskDto(t, pages)),
      pages: pages
        .slice(-PAGES_SHOWN)
        .reverse()
        .map(
          (p): ResearchPageDto => ({
            id: p.id,
            topic: topicOf.get(p.taskId) ?? "",
            url: p.url,
            site: p.site,
            title: p.title,
            kept: p.kept,
            trust: p.trust,
            reason: p.reason,
            documentId: p.documentId,
            createdAt: p.createdAt.toISOString(),
          }),
        ),
      searchReady: webTools(ctx).ready(),
    };
  }

  const interviewOnly = (run: ResearchRun) => {
    if (run.status !== "interview") throw new HttpError(409, "research_started");
  };

  return new Hono()
    .get("/", async (c) => {
      const runs = await db.researchRun.findMany({ where: LIVE, orderBy: { createdAt: "desc" }, take: 30 });
      const out: ResearchRunSummary[] = [];
      for (const run of runs) {
        const tasks = await db.researchTask.findMany({ where: { runId: run.id } });
        out.push(summaryOf(run, tasks, await counts(run.id)));
      }
      return c.json(out);
    })
    .post("/", async (c) => {
      try {
        const body = createInput.parse(await c.req.json());
        const session = await db.session.create({
          data: { kind: "interview", title: body.topic, deviceId },
        });
        const brief = mergeBrief(readBrief({}), { topic: body.topic });
        const run = await db.researchRun.create({
          data: {
            sessionId: session.id,
            brief: brief as object,
            budgetUsd: budgetFor(ctx, brief),
            deviceId,
          },
        });
        return c.json<ResearchRunDetail>(await detail(run.id), 201);
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/:id", async (c) => {
      try {
        return c.json<ResearchRunDetail>(await detail(c.req.param("id")));
      } catch (error) {
        return fail(c, error);
      }
    })
    .delete("/:id", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        if (runner.isRunning(run.id)) await runner.stop(run.id);
        await db.researchRun.update({ where: { id: run.id }, data: { deletedAt: new Date() } });
        await db.session.update({ where: { id: run.sessionId }, data: { deletedAt: new Date(), deviceId } });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/messages", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        interviewOnly(run);
        const { text } = messageInput.parse(await c.req.json());
        const stored = await db.message.findMany({
          where: { sessionId: run.sessionId, ...LIVE },
          orderBy: { createdAt: "asc" },
        });
        const history = historyMessages([...stored, { role: "user", text, parts: null }]);
        const turn = await runInterviewTurn(ctx, { brief: readBrief(run.brief), history });
        await db.message.create({ data: { sessionId: run.sessionId, role: "user", text, deviceId } });
        await db.message.create({
          data: {
            sessionId: run.sessionId,
            role: "assistant",
            text: turn.text,
            parts: {
              messages: turn.messages,
              pushback: turn.extras.pushback,
              choices: turn.extras.choices,
            } as object,
            deviceId,
          },
        });
        await db.researchRun.update({
          where: { id: run.id },
          data: { brief: turn.brief as object, budgetUsd: budgetFor(ctx, turn.brief) },
        });
        await db.session.update({ where: { id: run.sessionId }, data: { title: turn.brief.topic } });
        return c.json<ResearchRunDetail>(await detail(run.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .patch("/:id/brief", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        interviewOnly(run);
        const patch = briefPatch.parse(await c.req.json());
        const brief = mergeBrief(readBrief(run.brief), patch);
        await db.researchRun.update({
          where: { id: run.id },
          data: { brief: brief as object, budgetUsd: budgetFor(ctx, brief) },
        });
        return c.json<ResearchRunDetail>(await detail(run.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/start", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        interviewOnly(run);
        const brief = readBrief(run.brief);
        if (!briefComplete(brief)) throw new HttpError(400, "brief_incomplete");
        if (!webTools(ctx).ready()) throw new HttpError(400, "no_search");
        if (!estimate(ctx, brief).model)
          throw new ProviderError("not_configured", "No model chosen for research");
        const module = await db.module.create({
          data: {
            name: brief.topic,
            kind: "research",
            goal: brief.goal,
            depth: brief.depth,
            unlocking: true,
            deviceId,
          },
        });
        await db.session.update({ where: { id: run.sessionId }, data: { moduleId: module.id } });
        await db.researchRun.update({
          where: { id: run.id },
          data: { moduleId: module.id, status: "queued", budgetUsd: budgetFor(ctx, brief) },
        });
        void runner.start(run.id);
        return c.json<ResearchRunDetail>(await detail(run.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/stop", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        await runner.stop(run.id);
        return c.json<ResearchRunDetail>(await detail(run.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/resume", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        if (!["stopped", "failed"].includes(run.status)) throw new HttpError(409, "not_stopped");
        const body = resumeInput.parse(await c.req.json().catch(() => ({})));
        // A run stopped by its budget gets half of it again, unless the learner sets a new one.
        const budgetUsd =
          body.budgetUsd ??
          (run.error === "budget" ? Math.max(run.costUsd, run.budgetUsd) * 1.5 : run.budgetUsd);
        await db.researchRun.update({
          where: { id: run.id },
          data: { status: "queued", error: null, budgetUsd },
        });
        void runner.start(run.id);
        return c.json<ResearchRunDetail>(await detail(run.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/seen", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        await db.researchRun.update({ where: { id: run.id }, data: { seenAt: run.seenAt ?? new Date() } });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/:id/plan", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        if (run.status !== "done" || !run.plan) throw new HttpError(409, "plan_not_ready");
        const plan = run.plan as unknown as ResearchPlan;
        // The saved page's part each source cites, so the review can open it at the quote.
        const ids = [
          ...plan.chapters.flatMap((ch) => ch.concepts.flatMap((x) => x.sources.map((s) => s.sectionId))),
          ...plan.dropped.flatMap((d) => d.concept?.sources.map((s) => s.sectionId) ?? []),
        ];
        const sections = await db.section.findMany({
          where: { id: { in: ids } },
          select: { id: true, pageStart: true },
        });
        const page = new Map(sections.map((s) => [s.id, s.pageStart]));
        const withPages = <
          T extends { sources: ResearchPlan["chapters"][number]["concepts"][number]["sources"] },
        >(
          x: T,
        ): T => ({ ...x, sources: x.sources.map((s) => ({ ...s, page: page.get(s.sectionId) ?? 1 })) });
        return c.json<ResearchPlan>({
          ...plan,
          chapters: plan.chapters.map((ch) => ({ ...ch, concepts: ch.concepts.map(withPages) })),
          dropped: plan.dropped.map((d) => (d.concept ? { ...d, concept: withPages(d.concept) } : d)),
        });
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/module", async (c) => {
      try {
        const run = await load(c.req.param("id"));
        const input = researchModuleInput.parse(await c.req.json());
        return c.json<ResearchModuleResult>(await createResearchModule(ctx, run, input));
      } catch (error) {
        return fail(c, error);
      }
    });
}
