import type { ModuleDetail } from "@sokra/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, LoaderCircle, Play, Sparkles, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useStartLecture } from "@/views/lectures/parts.tsx";
import { useDocuments } from "@/views/material/documents.tsx";
import { GUIDE_STEPS, type GuideState, type GuideStepId, guideState } from "./guide.ts";
import { useExtraction } from "./useExtraction.ts";

const hiddenKey = (moduleId: string) => `sokra.moduleGuide.hidden.${moduleId}`;

export interface GuideActions {
  /** Opens the outline paste dialog. */
  onPaste: () => void;
  onShowMaterial: () => void;
  /** Shows the outline filtered to undecided terms. */
  onShowProposals: () => void;
}

/**
 * "Next steps" for a module: outline, material, concept proposals, learning goals, first review.
 * It shows what comes next and offers the action for it, so nobody is left with uploaded PDFs and
 * no idea what to do with them. It hides itself after the first review, or when the learner closes it.
 */
export function ModuleGuide({ module, ...actions }: { module: ModuleDetail } & GuideActions) {
  const t = useT();
  const queryClient = useQueryClient();
  const documents = useDocuments(module.id);
  const extraction = useExtraction(module.id);
  const overview = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  const [hidden, setHidden] = useState(() => localStorage.getItem(hiddenKey(module.id)) === "1");

  // Newly indexed material changes what extraction can read.
  const ready = documents.data?.filter((d) => d.status === "ready").length ?? 0;
  useEffect(() => {
    if (ready > 0) void queryClient.invalidateQueries({ queryKey: ["extraction", module.id] });
  }, [ready, module.id, queryClient]);

  if (hidden || !documents.data || !overview.data) return null;
  const stats = overview.data.modules.find((m) => m.moduleId === module.id);
  const state = guideState({
    module,
    documents: documents.data,
    extraction: extraction.status,
    cards: { total: stats?.cards ?? 0, reviewed: stats?.reviewed ?? 0, due: stats?.due ?? 0 },
  });
  if (!state.current) return null;
  const doneCount = GUIDE_STEPS.filter((s) => state.done[s]).length;

  const hide = () => {
    localStorage.setItem(hiddenKey(module.id), "1");
    setHidden(true);
  };

  return (
    <section
      className="flex animate-fade-up flex-col gap-4 rounded-lg border bg-card p-5"
      aria-labelledby="guide-title"
      data-testid="module-guide"
    >
      <header className="flex items-center gap-3">
        <h2 id="guide-title" className="type-heading">
          {t("guide.title")}
        </h2>
        <span className="flex-1 type-small text-muted-foreground">
          {t("guide.progress", { done: doneCount, total: GUIDE_STEPS.length })}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="-my-1 size-8 text-muted-foreground"
          aria-label={t("guide.hide")}
          title={t("guide.hide")}
          onClick={hide}
        >
          <X />
        </Button>
      </header>
      <ol className="grid gap-2 md:grid-cols-5">
        {GUIDE_STEPS.map((step, i) => (
          <Step key={step} index={i + 1} step={step} state={state} />
        ))}
      </ol>
      <div className="flex flex-col gap-3 border-t pt-4" data-testid={`guide-current-${state.current}`}>
        <StepBody step={state.current} state={state} module={module} extraction={extraction} {...actions} />
      </div>
    </section>
  );
}

function Step({ index, step, state }: { index: number; step: GuideStepId; state: GuideState }) {
  const t = useT();
  const done = state.done[step];
  const current = state.current === step;
  return (
    <li
      className={cn(
        "flex items-start gap-2.5 rounded-md border border-transparent px-3 py-2.5",
        current && "border-primary/30 bg-accent",
        // Phones show only the current step; the header counts the rest.
        !current && "max-md:hidden",
      )}
      aria-current={current ? "step" : undefined}
      data-testid={`guide-step-${step}`}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full border type-small font-medium",
          done && "border-primary bg-primary text-primary-foreground",
          current && !done && "border-primary bg-card text-primary",
          !done && !current && "text-muted-foreground",
        )}
      >
        {done ? <Check className="size-3.5" /> : index}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className={cn("type-small font-medium", !done && !current && "text-muted-foreground")}>
          {t(`guide.${step}.title` as MessageKey)}
        </span>
        {done && <span className="type-small text-muted-foreground">{doneNote(t, step, state)}</span>}
        <span className="sr-only">{done ? t("guide.stepDone") : current ? t("guide.stepCurrent") : ""}</span>
      </span>
    </li>
  );
}

function doneNote(t: ReturnType<typeof useT>, step: GuideStepId, state: GuideState): string {
  const c = state.counts;
  switch (step) {
    case "outline":
      return t("guide.outline.done", { count: c.chapters });
    case "material":
      return t("guide.material.done", { count: c.documents });
    case "concepts":
      return t("guide.concepts.done", { count: c.concepts });
    case "goals":
      return t("guide.goals.done", { count: c.learning });
    case "learn":
      return "";
  }
}

function StepBody({
  step,
  state,
  module,
  extraction,
  onPaste,
  onShowMaterial,
  onShowProposals,
}: {
  step: GuideStepId;
  state: GuideState;
  module: ModuleDetail;
  extraction: ReturnType<typeof useExtraction>;
} & GuideActions) {
  const t = useT();
  const c = state.counts;
  const text = (key: string, values?: Record<string, string | number>) => (
    <p className="max-w-prose type-small text-muted-foreground">{t(key as MessageKey, values)}</p>
  );
  const row = (children: ReactNode) => <div className="flex flex-wrap items-center gap-2">{children}</div>;

  switch (step) {
    case "outline":
      return (
        <>
          {text("guide.outline.body")}
          {row(<Button onClick={onPaste}>{t("outline.paste.open")}</Button>)}
        </>
      );
    case "material":
      return (
        <>
          {text("guide.material.body")}
          {c.indexing > 0 && (
            <p className="flex items-center gap-2 type-small" role="status">
              <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
              {t("guide.material.indexing", { count: c.indexing })}
            </p>
          )}
          {c.failed > 0 && c.indexing === 0 && (
            <p className="type-small text-rate-again">{t("guide.material.failed", { count: c.failed })}</p>
          )}
          {row(<Button onClick={onShowMaterial}>{t("guide.material.action")}</Button>)}
        </>
      );
    case "concepts": {
      const s = extraction.status;
      if (s && !s.available) {
        return (
          <>
            {text("guide.concepts.body")}
            <p className="type-small">
              {t("extraction.noModel")}{" "}
              <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
                {t("extraction.toSettings")}
              </Link>
            </p>
          </>
        );
      }
      if (s && s.chaptersWithMaterial === 0) {
        return (
          <>
            {text("guide.concepts.unlinked")}
            {row(
              <Button variant="outline" onClick={onShowMaterial}>
                {t("guide.material.action")}
              </Button>,
            )}
          </>
        );
      }
      return (
        <>
          {text("guide.concepts.body")}
          {extraction.running && s ? (
            <p className="flex items-center gap-2 type-small" role="status">
              <LoaderCircle className="size-4 animate-spin text-primary" aria-hidden />
              {t("extraction.running", { done: s.chaptersDone, total: s.chaptersTotal })}
            </p>
          ) : (
            s?.state === "failed" && (
              <p className="type-small text-rate-again" role="alert">
                {t("extraction.failed", { message: s.error ?? "" })}
              </p>
            )
          )}
          {row(
            <Button
              disabled={!s || extraction.running || extraction.start.isPending}
              onClick={() => extraction.start.mutate()}
            >
              <Sparkles aria-hidden />
              {t("extraction.start")}
            </Button>,
          )}
        </>
      );
    }
    case "goals":
      return (
        <>
          {text("guide.goals.body")}
          {row(
            c.proposals > 0 ? (
              <Button onClick={onShowProposals}>{t("guide.goals.action", { count: c.proposals })}</Button>
            ) : (
              <Button variant="outline" onClick={onShowProposals}>
                {t("guide.goals.actionNone")}
              </Button>
            ),
          )}
        </>
      );
    case "learn":
      // Concepts not covered yet have no cards to review: the first lecture comes first.
      if (state.lectureFirst) return <LectureStep module={module} />;
      return (
        <>
          {text("guide.learn.body", { count: c.learning })}
          {row(
            <>
              <Button asChild>
                <Link to="/flashcards/review" search={{ moduleId: module.id }}>
                  {t("guide.learn.review")}
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link to="/sessions">{t("guide.learn.session")}</Link>
              </Button>
            </>,
          )}
        </>
      );
  }
}

function LectureStep({ module }: { module: ModuleDetail }) {
  const t = useT();
  const start = useStartLecture(module.id);
  const next = module.chapters.find((c) => c.id === module.nextChapterId);
  const count = module.progress.total - module.progress.inRotation - module.progress.known;
  return (
    <>
      <p className="max-w-prose type-small text-muted-foreground">
        {t("guide.learn.bodyLecture", { count })}
      </p>
      {next && (
        <div className="flex flex-wrap items-center gap-2">
          {module.continueLectureId ? (
            <Button asChild>
              <Link to="/sessions/$sessionId" params={{ sessionId: module.continueLectureId }}>
                <Play aria-hidden />
                {t("module.lectures.continue", { chapter: next.title })}
              </Link>
            </Button>
          ) : (
            <Button disabled={start.isPending} onClick={() => start.mutate({ outlineNodeId: next.id })}>
              <Play aria-hidden />
              {t("module.lectures.start", { chapter: next.title })}
            </Button>
          )}
          {start.isError && <span className="type-small text-rate-again">{t("module.saveError")}</span>}
        </div>
      )}
    </>
  );
}
