/**
 * Runs research runs in the background of a workspace: plan → explore → outline → concepts → check.
 * Every step stores its result before the next starts, so a run continues after a restart from the
 * last finished step (agents that were cut off start over). Closing the browser does not matter: the
 * progress view only reads what is stored here.
 */
import type {
  ResearchActivityKind,
  ResearchBrief,
  ResearchConcept,
  ResearchPlan,
  ResearchSource,
} from "@sokra/shared";
import type { AiContext } from "../ai/run.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { normalUrl } from "../web/save.ts";
import { webTools } from "../web/tools.ts";
import {
  type CheckedSource,
  mergeOutline,
  planTopics,
  type ResearcherResult,
  type ResearchOutline,
  type ResearchTopic,
  runResearcher,
  verifyChapter,
  type WrittenConcept,
  writeChapter,
} from "./agents.ts";
import { readBrief } from "./brief.ts";
import { BudgetExceeded, RunLedger } from "./calls.ts";

/** Researchers and writers at once. */
export const PARALLEL = 4;

class Stopped extends Error {}

/**
 * Runs `fn` over `items`, at most `limit` at once. After a failure no new item starts; the ones
 * running finish first (they stop soon anyway: the budget or the stop signal ends their next call).
 */
async function pool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  const queue = [...items];
  let failed = false;
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    for (let item = queue.shift(); item !== undefined && !failed; item = queue.shift()) {
      try {
        await fn(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  });
  const results = await Promise.allSettled(workers);
  const rejected = results.find((r) => r.status === "rejected");
  if (rejected) throw rejected.reason;
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

export class ResearchRunner {
  private readonly running = new Map<string, { abort: AbortController; done: Promise<void> }>();

  constructor(private readonly ctx: AiContext) {}

  /** After a restart: agents that were cut off start over, runs that were going continue. */
  async resume() {
    const { db } = this.ctx;
    const runs = await db.researchRun.findMany({
      where: { status: { in: ["queued", "running"] }, deletedAt: null },
    });
    for (const run of runs) {
      await db.researchTask.updateMany({
        where: { runId: run.id, status: "running" },
        data: { status: "queued", activityKind: "queued", activity: null, activityUrl: null },
      });
      this.start(run.id);
    }
  }

  /** Starts (or continues) a run unless it already runs. */
  start(runId: string) {
    const existing = this.running.get(runId);
    if (existing) return existing.done;
    const abort = new AbortController();
    const done = this.run(runId, abort.signal).finally(() => this.running.delete(runId));
    this.running.set(runId, { abort, done });
    return done;
  }

  isRunning(runId: string) {
    return this.running.has(runId);
  }

  async stop(runId: string) {
    const entry = this.running.get(runId);
    if (entry) {
      entry.abort.abort(new Stopped("Stopped by the learner"));
      await entry.done.catch(() => {});
    }
    await this.ctx.db.researchRun.updateMany({
      where: { id: runId, status: { in: ["queued", "running"] } },
      data: { status: "stopped", error: "stopped" },
    });
    await this.ctx.db.researchTask.updateMany({
      where: { runId, status: { in: ["running", "queued"] } },
      data: { status: "queued", activityKind: "queued", activity: null, activityUrl: null },
    });
  }

  /** Resolves once no run is going (tests). */
  async idle() {
    while (this.running.size)
      await Promise.all([...this.running.values()].map((r) => r.done.catch(() => {})));
  }

  private async run(runId: string, signal: AbortSignal) {
    const { db } = this.ctx;
    const row = await db.researchRun.findUnique({ where: { id: runId } });
    if (!row?.moduleId || !["queued", "running"].includes(row.status)) return;
    await db.researchRun.update({
      where: { id: runId },
      data: { status: "running", error: null, startedAt: row.startedAt ?? new Date() },
    });
    const ledger = new RunLedger(this.ctx, runId, row.budgetUsd, row.costUsd, signal);
    try {
      await this.phases(runId, row.moduleId, readBrief(row.brief), ledger, signal);
      await db.researchRun.update({
        where: { id: runId },
        data: { status: "done", finishedAt: new Date(), error: null },
      });
    } catch (error) {
      const stopped = signal.aborted || error instanceof Stopped;
      const budget = error instanceof BudgetExceeded;
      const message = error instanceof Error ? error.message : String(error);
      if (!stopped && !budget) console.warn(`[research] run ${runId} failed: ${message.slice(0, 500)}`);
      await db.researchRun.update({
        where: { id: runId },
        data: {
          status: stopped || budget ? "stopped" : "failed",
          error: stopped ? "stopped" : budget ? "budget" : message.slice(0, 500),
        },
      });
      await db.researchTask.updateMany({
        where: { runId, status: "running" },
        data: { status: "queued", activityKind: "queued", activity: null, activityUrl: null },
      });
    }
  }

  private async lead(runId: string) {
    const { db } = this.ctx;
    const existing = await db.researchTask.findFirst({ where: { runId, role: "lead" } });
    return (
      existing ??
      db.researchTask.create({
        data: { runId, role: "lead", position: 0, title: "Lead researcher", status: "running" },
      })
    );
  }

  private async activity(
    taskId: string,
    kind: ResearchActivityKind,
    detail: string | null = null,
    url: string | null = null,
  ) {
    await this.ctx.db.researchTask.update({
      where: { id: taskId },
      data: { activityKind: kind, activity: detail?.slice(0, 300) ?? null, activityUrl: url },
    });
  }

  private async phases(
    runId: string,
    moduleId: string,
    brief: ResearchBrief,
    ledger: RunLedger,
    signal: AbortSignal,
  ) {
    const { db } = this.ctx;
    const ctx = this.ctx;
    const lead = await this.lead(runId);
    await db.researchTask.update({ where: { id: lead.id }, data: { status: "running" } });
    const phase = (p: "plan" | "explore" | "outline" | "concepts" | "check") =>
      db.researchRun.update({ where: { id: runId }, data: { phase: p } });

    // Plan: topics, one researcher each.
    let researchers = await db.researchTask.findMany({
      where: { runId, role: "researcher" },
      orderBy: { position: "asc" },
    });
    if (researchers.length === 0) {
      await phase("plan");
      await this.activity(lead.id, "plan");
      const topics = await planTopics(ctx, ledger, lead.id, brief);
      await db.researchTask.createMany({
        data: topics.map((t, i) => ({
          runId,
          role: "researcher" as const,
          position: i + 1,
          title: t.title,
          input: json(t),
          activityKind: "queued",
        })),
      });
      researchers = await db.researchTask.findMany({
        where: { runId, role: "researcher" },
        orderBy: { position: "asc" },
      });
    }

    // Explore: researchers with fresh contexts, a few at once.
    await phase("explore");
    const kept = new Map<string, string>();
    for (const page of await db.researchPage.findMany({ where: { runId, kept: true } }))
      if (page.documentId) kept.set(normalUrl(page.url), page.documentId);
    const web = webTools(ctx);
    const open = researchers.filter((r) => r.status !== "done");
    const waiting = async () => {
      const left = await db.researchTask.count({
        where: { runId, role: "researcher", status: { in: ["queued", "running"] } },
      });
      await this.activity(lead.id, "wait", String(left));
    };
    await waiting();
    await pool(open, PARALLEL, async (task) => {
      signal.throwIfAborted();
      await db.researchTask.update({
        where: { id: task.id },
        data: { status: "running", startedAt: new Date(), pagesRead: 0, pagesKept: 0 },
      });
      try {
        const result = await runResearcher(
          ctx,
          ledger,
          {
            taskId: task.id,
            moduleId,
            brief,
            topic: task.input as unknown as ResearchTopic,
            web,
            keptElsewhere: kept,
          },
          {
            activity: (kind, detail, url) => this.activity(task.id, kind, detail, url ?? null),
            read: async () => {
              await db.researchTask.update({ where: { id: task.id }, data: { pagesRead: { increment: 1 } } });
            },
            judged: async (page) => {
              await db.researchPage.create({
                data: {
                  runId,
                  taskId: task.id,
                  url: page.url,
                  site: new URL(page.url).hostname.replace(/^www\./, ""),
                  title: page.title.slice(0, 300),
                  kept: page.kept,
                  trust: page.trust,
                  reason: page.reason,
                  documentId: page.documentId,
                },
              });
              if (page.kept)
                await db.researchTask.update({
                  where: { id: task.id },
                  data: { pagesKept: { increment: 1 } },
                });
            },
          },
        );
        await db.researchTask.update({
          where: { id: task.id },
          data: {
            status: "done",
            result: json(result),
            finishedAt: new Date(),
            activityKind: "done",
            activity: String(result.concepts.length),
            activityUrl: null,
          },
        });
      } catch (error) {
        if (signal.aborted || error instanceof BudgetExceeded) throw error;
        console.warn(`[research] researcher ${task.title} failed: ${String(error).slice(0, 300)}`);
        await db.researchTask.update({
          where: { id: task.id },
          data: { status: "failed", finishedAt: new Date(), activityKind: "failed", activity: null },
        });
      }
      await waiting();
    });
    signal.throwIfAborted();

    const explored = await db.researchTask.findMany({
      where: { runId, role: "researcher", status: "done" },
      orderBy: { position: "asc" },
    });
    if (explored.length === 0) throw new Error("No researcher finished its topic");
    const results = explored.map((t) => ({
      topic: t.title,
      result: t.result as unknown as ResearcherResult,
    }));

    // Outline: the lead merges the results into chapters (stored on the lead task).
    let outline = (await db.researchTask.findUniqueOrThrow({ where: { id: lead.id } }))
      .result as unknown as ResearchOutline | null;
    if (!outline) {
      await phase("outline");
      await this.activity(lead.id, "merge");
      outline = await mergeOutline(ctx, ledger, lead.id, brief, results);
      await db.researchTask.update({ where: { id: lead.id }, data: { result: json(outline) } });
    }

    // Candidates by name, from all researchers.
    const candidates = new Map<string, ResearcherResult["concepts"][number]>();
    for (const r of results)
      for (const c of r.result.concepts) {
        const key = c.name.toLowerCase();
        const prev = candidates.get(key);
        candidates.set(key, prev ? { ...prev, sources: [...prev.sources, ...c.sources] } : c);
      }
    const dropped: ResearchPlan["dropped"] = [...outline.dropped];
    const assigned = new Set<string>();
    const chapters = outline.chapters.map((ch) => ({
      ...ch,
      candidates: ch.concepts
        .map((name) => candidates.get(name.toLowerCase()))
        .filter((c): c is NonNullable<typeof c> => {
          if (!c || assigned.has(c.name.toLowerCase())) return false;
          assigned.add(c.name.toLowerCase());
          return true;
        }),
    }));
    for (const c of candidates.values())
      if (
        !assigned.has(c.name.toLowerCase()) &&
        !dropped.some((d) => d.name.toLowerCase() === c.name.toLowerCase())
      )
        dropped.push({ name: c.name, reason: "not part of any chapter" });
    const allNames = chapters.flatMap((c) => c.candidates.map((x) => x.name));

    // Concepts: a writer per chapter.
    await phase("concepts");
    let writers = await db.researchTask.findMany({
      where: { runId, role: "writer" },
      orderBy: { position: "asc" },
    });
    if (writers.length === 0) {
      await db.researchTask.createMany({
        data: chapters.map((ch, i) => ({
          runId,
          role: "writer" as const,
          position: i + 1,
          title: ch.title,
          input: json({ index: i }),
          activityKind: "queued",
        })),
      });
      writers = await db.researchTask.findMany({
        where: { runId, role: "writer" },
        orderBy: { position: "asc" },
      });
    }
    await this.activity(lead.id, "write", String(writers.filter((w) => w.status !== "done").length));
    await pool(
      writers.filter((w) => w.status !== "done"),
      PARALLEL,
      async (task) => {
        signal.throwIfAborted();
        const chapter = chapters[(task.input as { index: number }).index];
        if (!chapter) return;
        await db.researchTask.update({
          where: { id: task.id },
          data: { status: "running", startedAt: new Date(), activityKind: "write", activity: chapter.title },
        });
        const written = chapter.candidates.length
          ? await writeChapter(ctx, ledger, {
              taskId: task.id,
              moduleId,
              brief,
              chapter,
              candidates: chapter.candidates,
              allNames,
            })
          : [];
        await db.researchTask.update({
          where: { id: task.id },
          data: {
            status: "done",
            result: json(written),
            finishedAt: new Date(),
            activityKind: "done",
            activity: String(written.length),
          },
        });
      },
    );
    signal.throwIfAborted();
    const writtenByChapter = new Map<number, WrittenConcept[]>();
    for (const w of await db.researchTask.findMany({ where: { runId, role: "writer" } }))
      writtenByChapter.set(
        (w.input as { index: number }).index,
        (w.result as unknown as WrittenConcept[]) ?? [],
      );

    // Check: a verifier, one fresh call per chapter.
    await phase("check");
    let verifier = await db.researchTask.findFirst({ where: { runId, role: "verifier" } });
    verifier ??= await db.researchTask.create({
      data: { runId, role: "verifier", position: 1, title: "Verifier", activityKind: "queued" },
    });
    await this.activity(lead.id, "verify");
    const verdicts =
      (verifier.result as Record<string, Awaited<ReturnType<typeof verifyChapter>>> | null) ?? {};
    if (verifier.status !== "done") {
      await db.researchTask.update({
        where: { id: verifier.id },
        data: { status: "running", startedAt: verifier.startedAt ?? new Date() },
      });
      for (const [i, ch] of chapters.entries()) {
        if (verdicts[i]) continue;
        signal.throwIfAborted();
        await this.activity(verifier.id, "verify", ch.title);
        verdicts[i] = await verifyChapter(ctx, ledger, {
          taskId: verifier.id,
          chapter: ch.title,
          concepts: writtenByChapter.get(i) ?? [],
        });
        await db.researchTask.update({ where: { id: verifier.id }, data: { result: json(verdicts) } });
      }
      await db.researchTask.update({
        where: { id: verifier.id },
        data: {
          status: "done",
          finishedAt: new Date(),
          activityKind: "done",
          activity: String(Object.values(verdicts).reduce((n, v) => n + v.length, 0)),
        },
      });
    }

    // The plan: checked concepts with enough reliable sources.
    const plan = await this.buildPlan(brief, chapters, writtenByChapter, verdicts, dropped);
    await db.researchRun.update({ where: { id: runId }, data: { plan: json(plan) } });
    await db.researchTask.update({
      where: { id: lead.id },
      data: { status: "done", finishedAt: new Date(), activityKind: "done", activity: null },
    });
  }

  private async buildPlan(
    brief: ResearchBrief,
    chapters: { title: string; summary: string }[],
    written: Map<number, WrittenConcept[]>,
    verdicts: Record<string, Awaited<ReturnType<typeof verifyChapter>>>,
    dropped: ResearchPlan["dropped"],
  ): Promise<ResearchPlan> {
    const docIds = [...written.values()].flatMap((w) => w.flatMap((c) => c.sources.map((s) => s.documentId)));
    const docs = await this.ctx.db.document.findMany({
      where: { id: { in: [...new Set(docIds)] } },
      select: { id: true, url: true, site: true, title: true, trust: true },
    });
    const docById = new Map(docs.map((d) => [d.id, d]));
    const known = new Set(brief.known.map((k) => k.toLowerCase()));
    const toSource = (s: CheckedSource): ResearchSource | null => {
      const d = docById.get(s.documentId);
      return d
        ? {
            sectionId: s.sectionId,
            documentId: d.id,
            url: d.url ?? "",
            site: d.site ?? "",
            title: d.title,
            trust: d.trust,
            quote: s.quote,
          }
        : null;
    };
    return {
      known: brief.known,
      dropped,
      chapters: chapters.map((ch, i) => {
        const concepts: ResearchConcept[] = [];
        for (const c of written.get(i) ?? []) {
          const verdict = verdicts[i]?.find((v) => v.name.toLowerCase() === c.name.toLowerCase());
          if (verdict?.verdict === "drop") {
            dropped.push({ name: c.name, reason: verdict.reason ?? "not supported by its sources" });
            continue;
          }
          const sources = c.sources.map(toSource).filter((s): s is ResearchSource => s !== null);
          if (!enoughSources(sources)) {
            dropped.push({
              name: c.name,
              reason: "fewer than one primary or two independent reference sources",
            });
            continue;
          }
          concepts.push({
            name: c.name,
            shortDefinition:
              verdict?.verdict === "rewrite" && verdict.shortDefinition
                ? verdict.shortDefinition
                : c.shortDefinition,
            definitionInContext:
              verdict?.verdict === "rewrite" && verdict.definitionInContext
                ? verdict.definitionInContext
                : c.definitionInContext,
            known: known.has(c.name.toLowerCase()),
            relations: c.relations,
            sources,
          });
        }
        return { title: ch.title, summary: ch.summary, concepts };
      }),
    };
  }
}

/** One primary source, or two reference (or unrated but kept) sources from different sites. */
export function enoughSources(sources: ResearchSource[]): boolean {
  if (sources.some((s) => s.trust === "primary")) return true;
  return new Set(sources.map((s) => s.site)).size >= 2;
}
