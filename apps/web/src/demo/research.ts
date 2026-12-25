import type {
  ResearchBrief,
  ResearchPageDto,
  ResearchPlan,
  ResearchRunDetail,
  ResearchRunSummary,
  ResearchTaskDto,
} from "@sokra/shared";
import { CONTAINERS_BRIEF, MEMORY_BRIEF, MEMORY_PLAN } from "./data/research.ts";
import type { DemoDocument } from "./data/types.ts";
import { daysFromNow, db } from "./store.ts";
import { found, moduleDetail } from "./views.ts";

/** Two finished research runs: one became the containers module, one waits for its review. */
interface Run {
  id: string;
  moduleId: string;
  brief: ResearchBrief;
  finishedDaysAgo: number;
  minutes: number;
  costUsd: number;
  applied: boolean;
  seen: boolean;
  /** Pages the researchers turned down: title, site, reason. */
  rejected: [title: string, site: string, reason: string][];
}

const RUNS: Run[] = [
  {
    id: "research-memory",
    moduleId: "memory",
    brief: MEMORY_BRIEF,
    finishedDaysAgo: 0.05,
    minutes: 9,
    costUsd: 0.62,
    applied: false,
    // Its notification would sit on top of the chat input on every visit.
    seen: true,
    rejected: [
      ["10 memory hacks you must know", "brain-tips.example.net", "a list of tips without sources"],
      ["Photographic memory course", "learn-fast.example.com", "sells a course"],
    ],
  },
  {
    id: "research-containers",
    moduleId: "containers",
    brief: CONTAINERS_BRIEF,
    finishedDaysAgo: 12,
    minutes: 17,
    costUsd: 1.48,
    applied: true,
    seen: true,
    rejected: [
      ["Containers explained in 5 minutes", "quick-dev.example.net", "too shallow for this module"],
      ["Our container platform", "cloud-vendor.example.com", "advertising"],
      ["Networking in 2016", "old-blog.example.net", "outdated"],
    ],
  },
];

const documentsOf = (run: Run) => db.documents.filter((d) => d.module === run.moduleId && d.web);

/** The accepted plan of the containers module, read back from the module itself. */
function plan(run: Run): ResearchPlan {
  if (!run.applied) return MEMORY_PLAN;
  return {
    chapters: moduleDetail(run.moduleId).outline.map((node) => ({
      title: node.title,
      summary: "",
      concepts: node.terms.map((t) => ({
        name: t.label,
        shortDefinition: t.definition ?? "",
        definitionInContext: t.definition ?? "",
        known: t.state === "known",
        relations: [],
        sources: [],
      })),
    })),
    dropped: [],
    known: run.brief.known,
  };
}

function summary(run: Run): ResearchRunSummary {
  const { chapters } = plan(run);
  const finished = daysFromNow(-run.finishedDaysAgo);
  return {
    id: run.id,
    topic: run.brief.topic,
    moduleId: run.moduleId,
    status: "done",
    phase: "check",
    progress: 100,
    costUsd: run.costUsd,
    budgetUsd: run.brief.budgetUsd ?? 3,
    startedAt: new Date(finished.getTime() - run.minutes * 60_000).toISOString(),
    finishedAt: finished.toISOString(),
    seen: run.seen,
    appliedAt: run.applied ? finished.toISOString() : null,
    chapters: chapters.length,
    concepts: chapters.reduce((n, c) => n + c.concepts.length, 0),
    sourcesKept: documentsOf(run).length,
    sourcesRejected: run.rejected.length,
    error: null,
  };
}

function tasks(run: Run): ResearchTaskDto[] {
  const { chapters } = plan(run);
  const documents = documentsOf(run);
  const base = {
    status: "done",
    activityKind: "done",
    activityUrl: null,
    pagesRead: 0,
    pagesKept: 0,
  } as const;
  const share = (i: number) => documents.filter((_, d) => d % run.brief.inScope.length === i);
  return [
    { ...base, id: `${run.id}-lead`, role: "lead", title: run.brief.topic, activity: null, trail: [] },
    ...run.brief.inScope.map((title, i): ResearchTaskDto => {
      const kept = share(i);
      const rejected = run.rejected[i];
      return {
        ...base,
        id: `${run.id}-r${i}`,
        role: "researcher",
        title,
        activity: String(kept.length + 1),
        pagesRead: kept.length + (rejected ? 1 : 0),
        pagesKept: kept.length,
        trail: [
          ...(rejected ? [{ site: rejected[1], kept: false, trust: null }] : []),
          ...kept.map((d) => ({ site: d.web?.site ?? "", kept: true, trust: d.web?.trust ?? null })),
        ],
      };
    }),
    ...chapters.map(
      (c, i): ResearchTaskDto => ({
        ...base,
        id: `${run.id}-w${i}`,
        role: "writer",
        title: c.title,
        activity: String(c.concepts.length),
        trail: [],
      }),
    ),
  ];
}

function pages(run: Run): ResearchPageDto[] {
  const at = daysFromNow(-run.finishedDaysAgo).toISOString();
  const topic = (i: number) => run.brief.inScope[i % run.brief.inScope.length] ?? "";
  const kept = documentsOf(run).map(
    (d: DemoDocument, i): ResearchPageDto => ({
      id: `${run.id}-p${i}`,
      topic: topic(i),
      url: d.web?.url ?? "",
      site: d.web?.site ?? "",
      title: d.title,
      kept: true,
      trust: d.web?.trust ?? null,
      reason: null,
      documentId: d.id,
      createdAt: at,
    }),
  );
  const rejected = run.rejected.map(
    ([title, site, reason], i): ResearchPageDto => ({
      id: `${run.id}-x${i}`,
      topic: topic(i),
      url: "https://example.net/",
      site,
      title,
      kept: false,
      trust: null,
      reason,
      documentId: null,
      createdAt: at,
    }),
  );
  return kept.flatMap((p, i) => (rejected[i] ? [p, rejected[i]] : [p]));
}

const find = (id: string) =>
  found(
    RUNS.find((r) => r.id === id),
    "research_not_found",
  );

export const researchRuns = () => RUNS.map(summary);
export const researchPlan = (id: string) => plan(find(id));
export const researchSeen = (id: string) => {
  find(id).seen = true;
};
export function researchRun(id: string): ResearchRunDetail {
  const run = find(id);
  return {
    ...summary(run),
    brief: run.brief,
    briefComplete: true,
    estimate: {
      chapters: run.brief.chapters,
      minutes: { min: 8, max: 20 },
      costUsd: run.costUsd,
      model: null,
    },
    messages: [],
    tasks: tasks(run),
    pages: pages(run),
    searchReady: true,
  };
}
