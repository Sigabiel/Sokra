/**
 * Runs research runs in the background of a workspace: plan → explore → outline → concepts → hunt →
 * check.
 * Every step stores its result before the next starts, so a run continues after a restart from the
 * last finished step (agents that were cut off start over). Closing the browser does not matter: the
 * progress view only reads what is stored here.
 */
import type {
  ResearchActivityKind,
  ResearchBrief,
  ResearchConcept,
  ResearchDropped,
  ResearchPhase,
  ResearchPlan,
  ResearchSource,
  SourceTrust,
} from "@sokra/shared";
import type { AiContext } from "../ai/run.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { normalUrl } from "../web/save.ts";
import { type WebTools, webTools } from "../web/tools.ts";
import {
  type CheckedSource,
  type HuntTarget,
  mergeOutline,
  planTopics,
  type ResearcherResult,
  type ResearchOutline,
  type ResearchTopic,
  runResearcher,
  topicCount,
  verifyChapter,
  type WrittenConcept,
  writeChapter,
} from "./agents.ts";
import { estimatedChapters, readBrief } from "./brief.ts";
import { BudgetExceeded, RunLedger } from "./calls.ts";
import { type Candidate, sameName } from "./match.ts";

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

  /**
   * One researcher or source hunter: its own fresh context, its pages recorded as they are judged.
   * Returns its result; the caller stores it.
   */
  private async explorer(
    runId: string,
    task: { id: string; title: string; input: unknown },
    shared: {
      moduleId: string;
      brief: ResearchBrief;
      web: WebTools;
      kept: Map<string, string>;
      ledger: RunLedger;
      hunt?: HuntTarget;
    },
  ): Promise<ResearcherResult> {
    const { db } = this.ctx;
    await db.researchTask.update({
      where: { id: task.id },
      data: { status: "running", startedAt: new Date(), pagesRead: 0, pagesKept: 0 },
    });
    const topic: ResearchTopic = shared.hunt
      ? { title: task.title, questions: [], outOfScope: [] }
      : (task.input as ResearchTopic);
    return runResearcher(
      this.ctx,
      shared.ledger,
      {
        taskId: task.id,
        moduleId: shared.moduleId,
        brief: shared.brief,
        topic,
        web: shared.web,
        keptElsewhere: shared.kept,
        lowBudget: shared.ledger.remainingShare < LOW_BUDGET,
        hunt: shared.hunt,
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
              credible: page.credible,
              credibility: page.credibility,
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
  }

  private async keptPages(runId: string) {
    const kept = new Map<string, string>();
    for (const page of await this.ctx.db.researchPage.findMany({ where: { runId, kept: true } }))
      if (page.documentId) kept.set(normalUrl(page.url), page.documentId);
    return kept;
  }

  /** Site, trust and the researcher's credibility verdict of saved pages, for the source rule. */
  private async sourceFacts(runId: string, documentIds: string[]) {
    const ids = [...new Set(documentIds)];
    const [docs, credible] = await Promise.all([
      this.ctx.db.document.findMany({
        where: { id: { in: ids } },
        select: { id: true, url: true, site: true, title: true, trust: true },
      }),
      this.ctx.db.researchPage.findMany({
        where: { runId, documentId: { in: ids }, credible: true },
        select: { documentId: true },
      }),
    ]);
    const credibleIds = new Set(credible.map((p) => p.documentId));
    return new Map(docs.map((d) => [d.id, { ...d, credible: credibleIds.has(d.id) }]));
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
    const phase = (p: ResearchPhase) => db.researchRun.update({ where: { id: runId }, data: { phase: p } });

    // Plan: topics, one researcher each, about one per expected chapter.
    let researchers = await db.researchTask.findMany({
      where: { runId, role: "researcher" },
      orderBy: { position: "asc" },
    });
    if (researchers.length === 0) {
      await phase("plan");
      await this.activity(lead.id, "plan");
      const count = topicCount(estimatedChapters(brief));
      const topics = await planTopics(ctx, ledger, lead.id, brief, count);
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
    const kept = await this.keptPages(runId);
    const web = webTools(ctx);
    const shared = { moduleId, brief, web, kept, ledger };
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
      try {
        const result = await this.explorer(runId, task, shared);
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

    // Candidates from all researchers, the same concept once, with stable ids for the outline.
    const candidates = candidatesOf(results);
    const byId = new Map(candidates.map((c) => [c.id, c]));

    // Outline: the lead merges the results into chapters (stored on the lead task).
    const stored = (await db.researchTask.findUniqueOrThrow({ where: { id: lead.id } })).result;
    let outline: ResearchOutline | null = isOutline(stored) ? stored : null;
    if (!outline) {
      await phase("outline");
      await this.activity(lead.id, "merge");
      outline = await mergeOutline(
        ctx,
        ledger,
        lead.id,
        brief,
        results.map((r) => ({ topic: r.topic, summary: r.result.summary, subtopics: r.result.subtopics })),
        candidates,
      );
      await db.researchTask.update({ where: { id: lead.id }, data: { result: json(outline) } });
    }
    const dropped: ResearchDropped[] = outline.dropped.flatMap((d) => {
      const c = byId.get(d.id);
      return c ? [{ name: c.name, code: d.code, reason: d.reason }] : [];
    });
    const chapters = outline.chapters.map((ch) => ({
      title: ch.title,
      summary: ch.summary,
      candidates: ch.candidateIds.map((id) => byId.get(id)).filter((c): c is ResearchCandidate => !!c),
    }));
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
    // A writer may cite fewer sources than its candidate had: the candidate's checked sources stay.
    const writtenByChapter = new Map<number, WrittenConcept[]>();
    for (const w of await db.researchTask.findMany({ where: { runId, role: "writer" } })) {
      const index = (w.input as { index: number }).index;
      const written = (w.result as unknown as WrittenConcept[]) ?? [];
      writtenByChapter.set(
        index,
        written.map((c) => {
          const candidate = chapters[index]?.candidates.find((x) => sameName(x.name, c.name));
          return candidate ? { ...c, sources: mergeSources(c.sources, candidate.sources) } : c;
        }),
      );
    }

    // Hunt: before a concept is dropped for too few sources, a source hunter per chapter looks for
    // more (also for chapters left without concepts). Skipped when the budget is nearly used up.
    await phase("hunt");
    let hunters = await db.researchTask.findMany({
      where: { runId, role: "hunter" },
      orderBy: { position: "asc" },
    });
    if (hunters.length === 0 && ledger.remainingShare >= LOW_BUDGET / 2) {
      const facts = await this.sourceFacts(
        runId,
        [...writtenByChapter.values()].flatMap((w) => w.flatMap((c) => c.sources.map((s) => s.documentId))),
      );
      const needs = chapters.flatMap((ch, index) => {
        const written = writtenByChapter.get(index) ?? [];
        const weak = written.filter((c) => !enoughSources(factsOf(c.sources, facts)));
        if (written.length > 0 && weak.length === 0) return [];
        const targets: HuntTarget["concepts"] = (
          written.length ? weak : ch.candidates.map((c) => ({ ...c, shortDefinition: c.definition }))
        ).map((c) => ({
          name: c.name,
          definition: c.shortDefinition,
          sites: [...new Set(factsOf(c.sources, facts).map((s) => s.site))],
        }));
        return [{ index, title: ch.title, targets }];
      });
      if (needs.length) {
        await db.researchTask.createMany({
          data: needs.map((n, i) => ({
            runId,
            role: "hunter" as const,
            position: i + 1,
            title: n.title,
            input: json({ index: n.index, targets: n.targets }),
            activityKind: "queued",
          })),
        });
        hunters = await db.researchTask.findMany({
          where: { runId, role: "hunter" },
          orderBy: { position: "asc" },
        });
      }
    }
    const hunting = async () => {
      const left = await db.researchTask.count({
        where: { runId, role: "hunter", status: { in: ["queued", "running"] } },
      });
      await this.activity(lead.id, "hunt", String(left));
    };
    await hunting();
    const huntKept = await this.keptPages(runId);
    await pool(
      hunters.filter((h) => h.status !== "done" && h.status !== "failed"),
      PARALLEL,
      async (task) => {
        signal.throwIfAborted();
        const input = task.input as { index: number; targets: HuntTarget["concepts"] };
        const chapter = chapters[input.index];
        if (!chapter) return;
        try {
          const found = await this.explorer(runId, task, {
            ...shared,
            kept: huntKept,
            hunt: { chapter, concepts: input.targets },
          });
          // A chapter without written concepts gets the hunter's concepts written up.
          const fresh = (writtenByChapter.get(input.index) ?? []).length ? [] : found.concepts;
          const written = fresh.length
            ? await writeChapter(ctx, ledger, {
                taskId: task.id,
                moduleId,
                brief,
                chapter,
                candidates: fresh,
                allNames,
              })
            : [];
          const result: HuntResult = {
            found: found.concepts,
            written: written.map((c) => {
              const candidate = fresh.find((x) => sameName(x.name, c.name));
              return candidate ? { ...c, sources: mergeSources(c.sources, candidate.sources) } : c;
            }),
          };
          await db.researchTask.update({
            where: { id: task.id },
            data: {
              status: "done",
              result: json(result),
              finishedAt: new Date(),
              activityKind: "done",
              activity: String(found.concepts.length),
              activityUrl: null,
            },
          });
        } catch (error) {
          if (signal.aborted || error instanceof BudgetExceeded) throw error;
          console.warn(`[research] hunter ${task.title} failed: ${String(error).slice(0, 300)}`);
          await db.researchTask.update({
            where: { id: task.id },
            data: { status: "failed", finishedAt: new Date(), activityKind: "failed", activity: null },
          });
        }
        await hunting();
      },
    );
    signal.throwIfAborted();
    for (const h of await db.researchTask.findMany({
      where: { runId, role: "hunter", status: "done" },
      orderBy: { position: "asc" },
    })) {
      const index = (h.input as { index: number }).index;
      const result = h.result as unknown as HuntResult | null;
      if (!result) continue;
      const list = writtenByChapter.get(index) ?? [];
      for (const f of result.found) {
        const target = list.find((c) => sameName(c.name, f.name));
        if (target) target.sources = mergeSources(target.sources, f.sources);
      }
      for (const w of result.written) if (!list.some((c) => sameName(c.name, w.name))) list.push(w);
      writtenByChapter.set(index, list);
    }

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
    const plan = await this.buildPlan(runId, brief, chapters, writtenByChapter, verdicts, dropped);
    await db.researchRun.update({ where: { id: runId }, data: { plan: json(plan) } });
    await db.researchTask.update({
      where: { id: lead.id },
      data: { status: "done", finishedAt: new Date(), activityKind: "done", activity: null },
    });
  }

  private async buildPlan(
    runId: string,
    brief: ResearchBrief,
    chapters: { title: string; summary: string }[],
    written: Map<number, WrittenConcept[]>,
    verdicts: Record<string, Awaited<ReturnType<typeof verifyChapter>>>,
    dropped: ResearchDropped[],
  ): Promise<ResearchPlan> {
    const facts = await this.sourceFacts(
      runId,
      [...written.values()].flatMap((w) => w.flatMap((c) => c.sources.map((s) => s.documentId))),
    );
    const isKnown = (name: string) => brief.known.some((k) => sameName(k, name));
    return {
      known: brief.known,
      dropped,
      chapters: chapters.map((ch, i) => {
        const concepts: ResearchConcept[] = [];
        for (const c of written.get(i) ?? []) {
          const verdict = verdicts[i]?.find((v) => sameName(v.name, c.name));
          if (verdict?.verdict === "drop") {
            dropped.push({ name: c.name, code: "failed_check", reason: verdict.reason ?? null });
            continue;
          }
          const sources = factsOf(c.sources, facts);
          const concept: ResearchConcept = {
            name: c.name,
            shortDefinition:
              verdict?.verdict === "rewrite" && verdict.shortDefinition
                ? verdict.shortDefinition
                : c.shortDefinition,
            definitionInContext:
              verdict?.verdict === "rewrite" && verdict.definitionInContext
                ? verdict.definitionInContext
                : c.definitionInContext,
            known: isKnown(c.name),
            relations: c.relations,
            sources,
          };
          if (!enoughSources(sources)) {
            // Kept in the plan, so the review can show its sources and offer "Keep anyway".
            dropped.push({ name: c.name, code: "few_sources", reason: null, chapter: i, concept });
            continue;
          }
          concepts.push(concept);
        }
        return { title: ch.title, summary: ch.summary, concepts };
      }),
    };
  }
}

/** Low on budget below this share: researchers report sooner, and below half of it nobody hunts. */
const LOW_BUDGET = 0.25;

/** A candidate concept for the outline: merged across researchers, with a stable id. */
type ResearchCandidate = Candidate & { sources: CheckedSource[] };

/** What a source hunter found: more sources for named concepts, and concepts for an empty chapter. */
interface HuntResult {
  found: ResearcherResult["concepts"];
  written: WrittenConcept[];
}

/** The researchers' concepts, the same name once (tolerantly), numbered c1, c2, … in report order. */
export function candidatesOf(results: { topic: string; result: ResearcherResult }[]): ResearchCandidate[] {
  const out: ResearchCandidate[] = [];
  for (const r of results)
    for (const c of r.result.concepts) {
      const prev = out.find((x) => sameName(x.name, c.name));
      if (prev) prev.sources = mergeSources(prev.sources, c.sources);
      else
        out.push({
          id: `c${out.length + 1}`,
          name: c.name,
          definition: c.definition,
          topic: r.topic,
          sources: c.sources,
        });
    }
  return out;
}

function mergeSources(a: CheckedSource[], b: CheckedSource[]): CheckedSource[] {
  const out = [...a];
  for (const s of b) if (!out.some((o) => o.sectionId === s.sectionId)) out.push(s);
  return out;
}

function factsOf(
  sources: CheckedSource[],
  facts: Map<
    string,
    {
      id: string;
      url: string | null;
      site: string | null;
      title: string;
      trust: SourceTrust | null;
      credible: boolean;
    }
  >,
): ResearchSource[] {
  return sources.flatMap((s) => {
    const d = facts.get(s.documentId);
    return d
      ? [
          {
            sectionId: s.sectionId,
            documentId: d.id,
            url: d.url ?? "",
            site: d.site ?? "",
            title: d.title,
            trust: d.trust,
            ...(d.credible && { credible: true }),
            quote: s.quote,
          },
        ]
      : [];
  });
}

function isOutline(value: unknown): value is ResearchOutline {
  const chapters = (value as ResearchOutline | null)?.chapters;
  return Array.isArray(chapters) && chapters.every((c) => Array.isArray(c.candidateIds));
}

/**
 * The source rule: one primary source, or reference sources from two different sites, or sources
 * from three different sites of which at least one is a reference source or a page the researcher
 * judged credible (named expert author or institution). Quotes are always checked in code first.
 */
export function enoughSources(sources: Pick<ResearchSource, "site" | "trust" | "credible">[]): boolean {
  if (sources.some((s) => s.trust === "primary")) return true;
  const referenceSites = new Set(sources.filter((s) => s.trust === "reference").map((s) => s.site));
  if (referenceSites.size >= 2) return true;
  const sites = new Set(sources.map((s) => s.site));
  return sites.size >= 3 && sources.some((s) => s.trust === "reference" || s.credible === true);
}
