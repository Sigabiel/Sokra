import type { ConceptProgress, LecturePlan, SessionDetail, TermState, ToolActivity } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, SquareStack, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useAgentT, useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { ForecastChart } from "./ForecastChart.tsx";

export const lectureKey = (sessionId: string) => ["lecture", sessionId] as const;

export function useLecturePlan(session: SessionDetail) {
  return useQuery({
    queryKey: lectureKey(session.id),
    queryFn: () => api.lecture(session.id),
    enabled: session.kind === "lecture",
  });
}

/** Starts a lecture (or a short repeat lecture on one concept) and opens it. */
export function useStartLecture(moduleId: string) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { outlineNodeId?: string; repeatTermId?: string }) =>
      api.createSession({ moduleId, kind: "lecture", ...v }),
    onSuccess: (session) => {
      queryClient.setQueryData(["session", session.id], session);
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      void navigate({ to: "/sessions/$sessionId", params: { sessionId: session.id } });
    },
  });
}

/** Switches a concept into the rotation or out of it, or marks it known; refreshes what shows it. */
export function useSetTermState(moduleId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { termId: string; state: TermState }) => api.updateTerm(v.termId, { state: v.state }),
    onSuccess: (module) => {
      queryClient.setQueryData(["module", moduleId], module);
      queryClient.invalidateQueries({ queryKey: ["lecture"] });
      queryClient.invalidateQueries({ queryKey: ["concept"] });
      queryClient.invalidateQueries({ queryKey: ["cards"] });
    },
  });
}

/** Where a concept stands, as a small dot (mockup Lecture.html: todo, now, rotation, learned, known). */
export function ConceptDot({
  state,
  now = false,
  learned = false,
}: {
  state: TermState;
  now?: boolean;
  learned?: boolean;
}) {
  if (state === "known")
    return (
      <span
        aria-hidden
        className="inline-flex size-[18px] flex-none items-center justify-center rounded-full border-[1.5px] border-line-strong bg-muted type-small text-muted-foreground"
      >
        –
      </span>
    );
  if (state === "in_rotation")
    return (
      <span
        aria-hidden
        className={cn(
          "inline-flex size-[18px] flex-none items-center justify-center rounded-full text-primary-foreground",
          learned ? "bg-rate-good" : "bg-primary",
        )}
      >
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  if (now)
    return (
      <span
        aria-hidden
        className="inline-flex size-[18px] flex-none items-center justify-center rounded-full border-2 border-primary"
      >
        <span className="size-2 animate-pulse rounded-full bg-primary" />
      </span>
    );
  return (
    <span
      aria-hidden
      className="inline-block size-[18px] flex-none rounded-full border-[1.5px] border-dashed border-line-strong"
    />
  );
}

/** A thin bar: covered (accent) and known (hatched), of all concepts. */
export function CoveredTrack({ progress, className }: { progress: ConceptProgress; className?: string }) {
  const pct = (n: number) => (progress.total ? (100 * n) / progress.total : 0);
  return (
    <div className={cn("flex h-1.5 overflow-hidden rounded-full bg-muted", className)} aria-hidden>
      <i
        className="block h-full bg-primary transition-[width] duration-500"
        style={{ width: `${pct(progress.inRotation)}%` }}
      />
      <i
        className="block h-full hatch transition-[width] duration-500"
        style={{ width: `${pct(progress.known)}%` }}
      />
    </div>
  );
}

/** "In rotation" switch for a concept of a module that unlocks concepts. */
export function RotationSwitch({
  moduleId,
  termId,
  label,
  state,
}: {
  moduleId: string;
  termId: string;
  label: string;
  state: TermState;
}) {
  const t = useT();
  const set = useSetTermState(moduleId);
  return (
    <Switch
      checked={state === "in_rotation"}
      disabled={set.isPending}
      aria-label={t("outline.rotation", { term: label })}
      title={t("outline.rotationNote")}
      onCheckedChange={(on) => set.mutate({ termId, state: on ? "in_rotation" : "not_covered" })}
      data-testid="rotation-switch"
    />
  );
}

function statusText(t: ReturnType<typeof useT>, c: LecturePlan["concepts"][number]) {
  if (c.state === "known") return t("lecture.state.known");
  if (c.state === "in_rotation")
    return c.learned ? t("lecture.state.learned") : t("lecture.state.rotation", { cards: c.cards });
  return c.now ? t("lecture.state.now") : t("lecture.state.notCovered");
}

/** The pace panel: today's lectures and unlocked concepts, and the forecast when it gets serious. */
function PacePanel({ plan }: { plan: LecturePlan }) {
  const t = useT();
  const { pace } = plan;
  const tomorrow = pace.forecast[0];
  const added = pace.forecast.reduce((sum, d) => sum + d.with - d.without, 0);
  return (
    <>
      <section
        className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-3"
        aria-label={t("lecture.today")}
      >
        <span className="type-label text-muted-foreground uppercase">{t("lecture.today")}</span>
        <div className="flex flex-wrap gap-x-6 gap-y-1">
          <span>
            <b className="text-[22px] tabular-nums">{pace.lecturesToday}</b>{" "}
            <span className="type-small text-muted-foreground">
              {t("lecture.today.lectures", { count: pace.lecturesToday })}
            </span>
          </span>
          <span>
            <b className="text-[22px] tabular-nums">{pace.unlockedToday}</b>{" "}
            <span className="type-small text-muted-foreground">
              {t("lecture.today.unlocked", { count: pace.unlockedToday })}
            </span>
          </span>
          <span>
            <b className="text-[22px] tabular-nums">+{pace.newConcepts}</b>{" "}
            <span className="type-small text-muted-foreground">
              {t("lecture.today.new", { count: pace.newConcepts })}
            </span>
          </span>
        </div>
      </section>
      <section
        className="flex animate-rise flex-col gap-3 rounded-lg border bg-card p-4 md:px-5"
        aria-label={t("lecture.forecast.title")}
      >
        <div>
          <h2 className="type-heading">{t("lecture.forecast.title")}</h2>
          <span className="type-small text-muted-foreground">{t("lecture.forecast.note")}</span>
        </div>
        <ForecastChart days={pace.forecast} goal={pace.dailyGoal} />
        {tomorrow && (
          <p className="type-small text-muted-foreground">
            {t("lecture.forecast.summary", {
              added,
              with: tomorrow.with,
              without: tomorrow.without,
              goal: pace.dailyGoal,
            })}
          </p>
        )}
      </section>
    </>
  );
}

/** "Lecture plan": the chapter's concepts with their states, "I know this", and the pace. */
export function LecturePlanPanel({ plan, started }: { plan: LecturePlan; started: boolean }) {
  const t = useT();
  const set = useSetTermState(plan.moduleId);
  const progress: ConceptProgress = {
    total: plan.concepts.length,
    known: plan.concepts.filter((c) => c.state === "known").length,
    inRotation: plan.concepts.filter((c) => c.state === "in_rotation").length,
    learned: 0,
  };
  const serious = plan.pace.level === "serious" && !started;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto" data-testid="lecture-plan">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="type-heading">
          {plan.chapterNumber} · {plan.chapterTitle}
        </h2>
        <span className="type-small text-muted-foreground tabular-nums" data-testid="lecture-counts">
          {t("lecture.plan.counts", {
            covered: progress.inRotation + progress.known,
            total: progress.total,
            known: progress.known,
          })}
        </span>
      </div>
      <CoveredTrack progress={progress} />
      {serious && <PacePanel plan={plan} />}
      <ol className="flex flex-col rounded-lg border bg-card">
        {plan.concepts.map((c) => (
          <li
            key={c.termId}
            className={cn(
              "grid grid-cols-[18px_1fr_auto] items-center gap-3 border-t px-4 py-3 first:border-t-0",
              c.now && "bg-accent",
            )}
            data-testid="lecture-concept"
            data-state={c.state}
          >
            <ConceptDot state={c.state} now={c.now} learned={c.learned} />
            <span className={cn("min-w-0 font-medium", c.state === "known" && "text-muted-foreground")}>
              {c.label}
              <span className="block type-small font-normal text-muted-foreground md:hidden">
                {statusText(t, c)}
              </span>
            </span>
            <span className="flex items-center gap-2">
              <span className="type-small text-muted-foreground max-md:hidden">{statusText(t, c)}</span>
              {c.state === "not_covered" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2"
                  disabled={set.isPending}
                  aria-label={t("lecture.knowThis.aria", { concept: c.label })}
                  onClick={() => set.mutate({ termId: c.termId, state: "known" })}
                >
                  {t("lecture.knowThis")}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ol>
      <p className="type-small text-muted-foreground">{t("lecture.plan.note")}</p>
    </div>
  );
}

/**
 * Before the first message: the prerequisites notice and the pace hint, each with its way out, and
 * the button that starts teaching.
 */
export function LectureStart({
  plan,
  disabled,
  onBegin,
}: {
  plan: LecturePlan;
  disabled: boolean;
  onBegin: () => void;
}) {
  const t = useAgentT();
  const start = useStartLecture(plan.moduleId);
  const { pace, prerequisites } = plan;
  const notices = Boolean(prerequisites) || pace.level !== "none";
  return (
    <div className="flex animate-fade-up flex-col gap-3" data-testid="lecture-start">
      <span className="type-label text-primary">{t("session.tutor")}</span>
      {pace.level !== "none" && (
        <div
          className={cn(
            "flex flex-col gap-2 rounded-r-md border-l-[3px] px-3.5 py-3",
            pace.level === "serious" ? "border-rate-again bg-diff-remove" : "border-concept bg-concept-soft",
          )}
          data-testid="pace-notice"
          data-level={pace.level}
        >
          <span
            className={cn(
              "flex items-center gap-2 font-semibold",
              pace.level === "serious" && "text-rate-again",
            )}
          >
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {pace.level === "serious"
              ? t("lecture.pace.serious.title", { number: pace.lecturesToday + 1 })
              : t("lecture.pace.gentle.title", { count: pace.lecturesToday })}
          </span>
          <span className="type-small">
            {pace.level === "serious"
              ? t("lecture.pace.serious.body", { unlocked: pace.unlockedToday })
              : t("lecture.pace.gentle.body")}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <Link to="/flashcards/review">{t("lecture.pace.review")}</Link>
            </Button>
            {!prerequisites && (
              <Button size="sm" variant="outline" disabled={disabled} onClick={onBegin}>
                {t("lecture.pace.anyway")}
              </Button>
            )}
          </div>
          {pace.level === "serious" && (
            <p className="type-small text-muted-foreground">{t("lecture.pace.note")}</p>
          )}
        </div>
      )}
      {prerequisites && (
        <div
          className="flex flex-col gap-2 rounded-r-md border-l-[3px] border-concept bg-concept-soft px-3.5 py-3"
          data-testid="prereq-notice"
        >
          <span className="flex items-center gap-2 font-semibold">
            <TriangleAlert aria-hidden className="size-4 shrink-0" />
            {t("lecture.prereq.title", { chapter: prerequisites.chapterTitle })}
          </span>
          <span className="type-small">
            {t("lecture.prereq.body", { concepts: prerequisites.concepts.join(", ") })}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={start.isPending}
              onClick={() => start.mutate({ outlineNodeId: prerequisites.chapterId })}
            >
              {t("lecture.prereq.first", { chapter: prerequisites.chapterTitle })}
            </Button>
            <Button size="sm" variant="outline" disabled={disabled} onClick={onBegin}>
              {t("lecture.prereq.anyway")}
            </Button>
          </div>
        </div>
      )}
      {!notices && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-muted-foreground">
            {plan.repeat
              ? t("lecture.intro.repeat", { concept: plan.repeat.label })
              : t("lecture.intro", { chapter: plan.chapterTitle, count: plan.concepts.length })}
          </p>
          <Button disabled={disabled} onClick={onBegin}>
            {t("lecture.start")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The tutor's proposal to add a concept to the rotation, with the evidence and the card change. */
export function UnlockProposal({
  activity,
  onDecide,
  busy,
}: {
  activity: Extract<ToolActivity, { tool: "propose_unlock" }>;
  onDecide: ((accept: boolean) => void) | null;
  busy: boolean;
}) {
  const t = useAgentT();
  return (
    <li
      className="my-1 flex animate-rise flex-col gap-2 rounded-md border border-primary bg-gradient-to-b from-accent to-card to-70% px-3.5 py-3"
      data-testid="unlock-proposal"
      data-status={activity.status}
    >
      <span className="flex items-center gap-2 font-semibold">
        <ConceptDot state="in_rotation" />
        {t("lecture.unlock.title", { concept: activity.concept })}
      </span>
      <p className="border-l-2 pl-2.5 type-small text-muted-foreground" data-testid="unlock-evidence">
        <span className="sr-only">{t("lecture.unlock.evidence")} </span>
        {activity.evidence}
      </p>
      {activity.definition && (
        <div
          className="flex flex-col gap-1.5 rounded-md border px-3 py-2.5 type-small"
          data-testid="definition-diff"
        >
          <span className="flex items-center gap-2 font-semibold">
            <SquareStack aria-hidden className="size-3.5" />
            {t("lecture.unlock.definition")}
          </span>
          <DefinitionDiff before={activity.definition.before} after={activity.definition.after} />
        </div>
      )}
      {activity.status === "open" ? (
        onDecide && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => onDecide(true)}>
              {t("lecture.unlock.accept")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecide(false)}>
              {t("lecture.unlock.decline")}
            </Button>
          </div>
        )
      ) : (
        <p
          className={cn(
            "type-small",
            activity.status === "accepted" ? "text-primary" : "text-muted-foreground",
          )}
        >
          {activity.status === "accepted" ? t("lecture.unlock.accepted") : t("lecture.unlock.declined")}
        </p>
      )}
    </li>
  );
}

/** Before and after of a card text: the common start and end stay plain, the change is marked. */
export function DefinitionDiff({ before, after }: { before: string; after: string }) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const removed = before.slice(start, before.length - end);
  const added = after.slice(start, after.length - end);
  return (
    <span>
      {after.slice(0, start)}
      {removed && <del className="bg-diff-remove text-muted-foreground">{removed}</del>}
      {added && <ins className="bg-diff-add no-underline">{added}</ins>}
      {after.slice(after.length - end)}
    </span>
  );
}
