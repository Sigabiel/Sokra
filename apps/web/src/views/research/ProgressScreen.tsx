import {
  RESEARCH_PHASES,
  type ResearchPhase,
  type ResearchRunDetail,
  type ResearchTaskDto,
} from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Bell,
  BookOpen,
  Check,
  CircleAlert,
  Clock,
  type LucideIcon,
  Play,
  Search,
  ShieldCheck,
  Square,
  SquarePen,
  Workflow,
} from "lucide-react";
import { useEffect, useState } from "react";
import { TrustBadge } from "@/components/sources.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useFormat } from "@/views/settings/format.ts";
import { isActive, ProgressRing, RejectedBadge, SiteTile } from "./parts.tsx";

/** Researchers and writers at once (as on the server). */
const PARALLEL = 4;

const ICON: Partial<Record<NonNullable<ResearchTaskDto["activityKind"]>, LucideIcon>> = {
  search: Search,
  read: BookOpen,
  judge: ShieldCheck,
  report: SquarePen,
  write: SquarePen,
  hunt: Search,
  verify: ShieldCheck,
  done: Check,
  failed: CircleAlert,
  queued: Clock,
};

type PhaseState = "done" | "run" | "todo";

function phaseState(run: ResearchRunDetail, phase: ResearchPhase): PhaseState {
  if (run.status === "done") return "done";
  const at = run.phase ? RESEARCH_PHASES.indexOf(run.phase) : -1;
  const i = RESEARCH_PHASES.indexOf(phase);
  return i < at ? "done" : i === at ? "run" : "todo";
}

function Phases({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const researchers = run.tasks.filter((r) => r.role === "researcher");
  const writers = run.tasks.filter((r) => r.role === "writer");
  const hunters = run.tasks.filter((r) => r.role === "hunter");
  const share = (tasks: ResearchTaskDto[]) =>
    tasks.length
      ? tasks.filter((x) => x.status === "done" || x.status === "failed").length / tasks.length
      : 0;
  const detail = (phase: ResearchPhase, state: PhaseState): string => {
    if (phase === "plan" && researchers.length)
      return t("research.phase.plan.done", { count: researchers.length });
    if (phase === "explore" && state === "run")
      return t("research.phase.explore.running", {
        count: researchers.filter((r) => r.status === "running").length,
      });
    if (phase === "explore" && state === "done")
      return t("research.phase.explore.done", {
        count: researchers.filter((r) => r.status === "done").length,
      });
    return t(`research.phase.${phase}.note` as MessageKey);
  };
  return (
    <section
      className="grid grid-cols-2 gap-y-4 rounded-lg border bg-card px-5.5 py-4.5 md:grid-cols-3 xl:grid-cols-6"
      aria-label={t("research.phases")}
    >
      {RESEARCH_PHASES.map((phase) => {
        const state = phaseState(run, phase);
        const fill =
          state === "done"
            ? 100
            : state === "todo"
              ? 0
              : phase === "explore"
                ? Math.max(8, share(researchers) * 100)
                : phase === "concepts"
                  ? Math.max(8, share(writers) * 100)
                  : phase === "hunt"
                    ? Math.max(8, share(hunters) * 100)
                    : 50;
        return (
          <div key={phase} className="flex flex-col gap-2 pr-4" data-phase={phase} data-state={state}>
            <div className="relative h-1 overflow-hidden rounded-[2px] bg-border">
              <i
                className={cn(
                  "absolute inset-y-0 left-0 rounded-[2px] bg-primary transition-[width] duration-700",
                  state === "run" && run.status === "running" && "shimmer",
                )}
                style={{ width: `${fill}%` }}
              />
            </div>
            <span
              className={cn("text-sm font-semibold", state === "todo" && "font-medium text-muted-foreground")}
            >
              {t(`research.phase.${phase}` as MessageKey)}
            </span>
            <span className="type-small text-muted-foreground">{detail(phase, state)}</span>
          </div>
        );
      })}
    </section>
  );
}

function useActivityText() {
  const t = useT();
  return (task: ResearchTaskDto): string => {
    const detail = task.activity ?? "";
    const kind = task.activityKind;
    if (task.role === "lead") {
      if (kind === "wait") return t("research.lead.wait", { count: Number(detail) || 0 });
      if (kind === "write") return t("research.lead.write", { count: Number(detail) || 0 });
      if (kind === "hunt") return t("research.lead.hunt", { count: Number(detail) || 0 });
      if (kind === "plan" || kind === "merge" || kind === "verify" || kind === "done")
        return t(`research.lead.${kind}`);
      return t("research.lead.start");
    }
    switch (kind) {
      case "search":
        return t("research.activity.search", { detail });
      case "read":
        return t("research.activity.read", { detail });
      case "judge":
        return t("research.activity.judge", { detail });
      case "report":
        return t("research.activity.report");
      case "write":
        return t("research.activity.write", { detail });
      case "verify":
        return t("research.activity.verify", { detail });
      case "failed":
        return t("research.activity.failed");
      case "done":
        return task.role === "researcher"
          ? t("research.activity.researcherDone", { concepts: Number(detail) || 0, kept: task.pagesKept })
          : task.role === "hunter"
            ? t("research.activity.hunterDone", { concepts: Number(detail) || 0, kept: task.pagesKept })
            : task.role === "verifier"
              ? t("research.activity.checked", { count: Number(detail) || 0 })
              : t("research.activity.done", { count: Number(detail) || 0 });
      default:
        return t("research.activity.queued", { parallel: PARALLEL });
    }
  };
}

function StatusDot({ status }: { status: ResearchTaskDto["status"] }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative size-2.5 shrink-0 rounded-full",
        status === "running" && "bg-primary",
        status === "done" && "bg-rate-good",
        status === "queued" && "bg-line-strong",
        status === "failed" && "bg-rate-again",
      )}
    >
      {status === "running" && (
        <span className="absolute -inset-1 animate-ping rounded-full border-2 border-primary opacity-60" />
      )}
    </span>
  );
}

function AgentCard({ task, live }: { task: ResearchTaskDto; live: boolean }) {
  const t = useT();
  const text = useActivityText()(task);
  const Icon = task.activityKind ? ICON[task.activityKind] : undefined;
  const running = live && task.status === "running";
  return (
    <article
      className="flex flex-col gap-2.5 overflow-hidden rounded-lg border bg-card px-4 py-3.5"
      data-testid="research-agent"
      data-status={task.status}
    >
      <div className="flex items-center gap-2.5">
        <StatusDot status={task.status} />
        <b className="min-w-0 flex-1 truncate font-semibold">{task.title}</b>
        <span className="type-small text-muted-foreground">{t(`research.task.${task.status}`)}</span>
      </div>
      <div className="flex min-h-5 items-center gap-2 type-small">
        {Icon && <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className={cn("min-w-0 flex-1 truncate", running && "animate-pulse")}>{text}</span>
      </div>
      {running && task.activityUrl && (
        <span className="-mt-1.5 truncate type-mono text-xs text-muted-foreground">
          {task.activityUrl.replace(/^https?:\/\//, "")}
        </span>
      )}
      {(task.role === "researcher" || task.role === "hunter") && (
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            {task.trail.map((p, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the trail only grows, in order
              <SiteTile key={i} site={p.site} kept={p.kept} trust={p.trust} size="sm" />
            ))}
          </div>
          <div className="flex gap-3.5 type-small text-muted-foreground">
            <span>{t("research.meta.read", { count: task.pagesRead })}</span>
            <span>{t("research.meta.kept", { count: task.pagesKept })}</span>
          </div>
        </div>
      )}
    </article>
  );
}

/** Minutes since the run started, updated every few seconds while it runs. */
export function useMinutes(run: ResearchRunDetail) {
  const [now, setNow] = useState(() => Date.now());
  const live = isActive(run);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [live]);
  if (!run.startedAt) return 0;
  const end = run.finishedAt && !live ? new Date(run.finishedAt).getTime() : now;
  return Math.max(0, Math.round((end - new Date(run.startedAt).getTime()) / 60_000));
}

function LeadCard({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const format = useFormat();
  const minutes = useMinutes(run);
  const lead = run.tasks.find((x) => x.role === "lead");
  const text = useActivityText();
  return (
    <article className="flex flex-wrap items-center gap-4 rounded-lg border bg-[linear-gradient(180deg,var(--surface-raised),var(--accent-soft)_260%)] px-4 py-3.5 sm:flex-nowrap">
      <ProgressRing value={run.progress} label={t("research.progress", { value: run.progress })} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <b className="font-semibold">{t("research.lead")}</b>
        <span className={cn("type-small", isActive(run) && "animate-pulse")}>
          {run.status === "stopped"
            ? t(run.error === "budget" ? "research.stopped.budget" : "research.stopped.learner")
            : run.status === "failed"
              ? t("research.failed", { error: run.error ?? "" })
              : lead
                ? text(lead)
                : t("research.lead.start")}
        </span>
      </div>
      <div className="flex flex-col gap-0.5 text-right type-small whitespace-nowrap text-muted-foreground">
        <span>{t("research.meta.minutes", { minutes })}</span>
        <span>
          {t("research.meta.budget", { cost: format.usd(run.costUsd), budget: format.usd(run.budgetUsd) })}
        </span>
        <span>{t("research.meta.sources", { kept: run.sourcesKept, rejected: run.sourcesRejected })}</span>
      </div>
    </article>
  );
}

function SourceFeed({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-labelledby="research-sources">
      <div className="flex items-center justify-between px-4 py-3.5">
        <h2 id="research-sources" className="type-heading">
          {t("research.sources.title")}
        </h2>
        <span className="type-small text-muted-foreground">{t("research.sources.newest")}</span>
      </div>
      {run.pages.length === 0 && (
        <p className="border-t px-4 py-6 text-center type-small text-muted-foreground">
          {t("research.sources.none")}
        </p>
      )}
      <ul>
        {run.pages.map((p) => (
          <li
            key={p.id}
            className="grid animate-fade-up grid-cols-[20px_1fr] gap-2.5 border-t px-4 py-2.5"
            data-testid="research-source"
            data-kept={p.kept}
          >
            <SiteTile site={p.site} kept={p.kept} trust={p.trust} />
            <div className="min-w-0">
              <a
                href={p.url}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  "block truncate text-sm font-medium text-foreground hover:underline",
                  !p.kept && "text-muted-foreground line-through",
                )}
              >
                {p.title}
              </a>
              <div className="flex items-center gap-2 type-small text-muted-foreground">
                {p.kept ? <TrustBadge trust={p.trust} /> : <RejectedBadge />}
                <span className="truncate">
                  {[p.site, p.topic, p.kept ? null : p.reason].filter(Boolean).join(" · ")}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <p className="border-t px-4 py-3 type-small text-muted-foreground">{t("research.sources.rule")}</p>
    </section>
  );
}

/** The finished plan at a glance, once the module is created from it (or while the research is shown). */
function PlanPreview({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const format = useFormat();
  const minutes = useMinutes(run);
  const plan = useQuery({ queryKey: ["research", run.id, "plan"], queryFn: () => api.researchPlan(run.id) });
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card px-5 py-4" data-testid="research-plan">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rate-good/10 text-rate-good">
          <Check className="size-4.5" />
        </span>
        <div className="flex flex-1 flex-col">
          <b className="font-semibold">
            {t(run.appliedAt ? "research.ready.created" : "research.ready.title", { topic: run.topic })}
          </b>
          <span className="type-small text-muted-foreground">
            {t("research.ready.detail", {
              chapters: run.chapters,
              concepts: run.concepts,
              sources: run.sourcesKept,
              minutes,
              cost: format.usd(run.costUsd),
            })}
          </span>
        </div>
      </div>
      <ol className="grid gap-x-6 gap-y-3 md:grid-cols-2">
        {plan.data?.chapters.map((ch, i) => (
          <li key={ch.title} className="flex flex-col gap-1">
            <span className="flex items-baseline gap-2">
              <span className="type-mono text-muted-foreground">{i + 1}</span>
              <span className="font-medium">{ch.title}</span>
              <span className="type-small text-muted-foreground">
                {t("research.ready.concepts", { count: ch.concepts.length })}
              </span>
            </span>
            <span className="pl-5 type-small text-muted-foreground">
              {ch.concepts.map((c) => c.name).join(", ")}
            </span>
          </li>
        ))}
      </ol>
      {run.appliedAt && <p className="type-small text-muted-foreground">{t("research.review.applied")}</p>}
    </section>
  );
}

export function ProgressActions({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const queryClient = useQueryClient();
  const set = (next: ResearchRunDetail) => {
    queryClient.setQueryData(["research", run.id], next);
    queryClient.invalidateQueries({ queryKey: ["research"], exact: true });
  };
  const stop = useMutation({ mutationFn: () => api.stopResearch(run.id), onSuccess: set });
  const resume = useMutation({ mutationFn: () => api.resumeResearch(run.id), onSuccess: set });
  if (isActive(run))
    return (
      <Button variant="outline" onClick={() => stop.mutate()} disabled={stop.isPending}>
        <Square />
        {t("research.stop")}
      </Button>
    );
  if (run.status === "stopped" || run.status === "failed")
    return (
      <Button variant="outline" onClick={() => resume.mutate()} disabled={resume.isPending}>
        <Play />
        {t(run.error === "budget" ? "research.resumeBudget" : "research.resume")}
      </Button>
    );
  if (run.moduleId)
    return (
      <Button variant="outline" asChild>
        <Link to="/modules/$moduleId" params={{ moduleId: run.moduleId }}>
          {t("research.openModule")}
        </Link>
      </Button>
    );
  return null;
}

export function ProgressScreen({ run }: { run: ResearchRunDetail }) {
  const t = useT();
  const live = isActive(run);
  const researchers = run.tasks.filter((x) => x.role === "researcher");
  const hunters = run.tasks.filter((x) => x.role === "hunter");
  const later = [
    ...run.tasks.filter((x) => x.role === "writer"),
    ...run.tasks.filter((x) => x.role === "verifier"),
  ];
  return (
    <div className="flex flex-col gap-5">
      <Phases run={run} />
      {run.status === "done" && <PlanPreview run={run} />}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-3">
          <LeadCard run={run} />
          {researchers.length === 0 && live && (
            <p className="flex items-center gap-2 px-1 type-small text-muted-foreground">
              <Workflow className="size-4" />
              {t("research.planning")}
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {researchers.map((task) => (
              <AgentCard key={task.id} task={task} live={live} />
            ))}
          </div>
          {later.length > 0 && (
            <>
              <h2 className="mt-2 type-label tracking-[.02em] text-muted-foreground uppercase">
                {t("research.writersTitle")}
              </h2>
              <div className="grid gap-3 md:grid-cols-2">
                {later.map((task) => (
                  <AgentCard key={task.id} task={task} live={live} />
                ))}
              </div>
            </>
          )}
          {hunters.length > 0 && (
            <>
              <h2 className="mt-2 type-label tracking-[.02em] text-muted-foreground uppercase">
                {t("research.huntersTitle")}
              </h2>
              <div className="grid gap-3 md:grid-cols-2" data-testid="research-hunters">
                {hunters.map((task) => (
                  <AgentCard key={task.id} task={task} live={live} />
                ))}
              </div>
            </>
          )}
          {live && (
            <div className="flex items-center gap-3 rounded-md bg-muted px-4 py-3 type-small">
              <Bell className="size-4 shrink-0" />
              <span className="flex-1">{t("research.leave")}</span>
            </div>
          )}
        </div>
        <SourceFeed run={run} />
      </div>
    </div>
  );
}
