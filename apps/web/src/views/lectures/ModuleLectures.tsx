import type { ChapterProgress, ConceptProgress, ModuleDetail } from "@sokra/shared";
import { Link } from "@tanstack/react-router";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";
import { useStartLecture } from "./parts.tsx";

const pct = (n: number, total: number) => (total ? Math.round((100 * n) / total) : 0);

function Swatch({ className }: { className: string }) {
  return <i aria-hidden className={cn("inline-block size-2.5 rounded-[3px]", className)} />;
}

/** The two progress bars of a module that unlocks concepts (mockup Lecture.html?s=module). */
function ProgressBars({ progress }: { progress: ConceptProgress }) {
  const t = useT();
  const { total, known, inRotation, learned } = progress;
  const covered = pct(inRotation + known, total);
  const done = pct(learned + known, total);
  return (
    <section className="grid gap-4 md:grid-cols-2" data-testid="module-progress">
      <div
        className="flex flex-col gap-2.5 rounded-lg border bg-card px-5 py-4"
        data-testid="progress-covered"
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="type-label text-muted-foreground uppercase">{t("module.lectures.covered")}</span>
          <span className="type-small text-muted-foreground">
            {t("module.lectures.coveredCount", { covered: inRotation + known, total, known })}
          </span>
        </div>
        <span
          className="text-[32px] leading-9 font-bold tracking-tight tabular-nums"
          data-testid="progress-value"
        >
          {covered}%
        </span>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <i
            className="block h-full bg-primary transition-[width] duration-500"
            style={{ width: `${pct(inRotation, total)}%` }}
          />
          <i
            className="block h-full hatch transition-[width] duration-500"
            style={{ width: `${pct(known, total)}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 type-small text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Swatch className="bg-primary" />
            {t("module.lectures.legend.covered")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Swatch className="hatch" />
            {t("module.lectures.legend.known")}
          </span>
        </div>
      </div>
      <div
        className="flex flex-col gap-2.5 rounded-lg border bg-card px-5 py-4"
        data-testid="progress-learned"
      >
        <div className="flex items-baseline justify-between gap-2">
          <span className="type-label text-muted-foreground uppercase">{t("module.lectures.learned")}</span>
          <span className="type-small text-muted-foreground">{t("module.lectures.learnedNote")}</span>
        </div>
        <span
          className="text-[32px] leading-9 font-bold tracking-tight tabular-nums"
          data-testid="progress-value"
        >
          {done}%
        </span>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <i
            className="block h-full bg-rate-good transition-[width] duration-500"
            style={{ width: `${pct(learned, total)}%` }}
          />
          <i
            className="block h-full hatch transition-[width] duration-500"
            style={{ width: `${pct(known, total)}%` }}
          />
          <i
            className="block h-full bg-accent transition-[width] duration-500"
            style={{ width: `${pct(inRotation - learned, total)}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-x-3.5 gap-y-1 type-small text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Swatch className="bg-rate-good" />
            {t("module.lectures.legend.learned", { count: learned })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Swatch className="hatch" />
            {t("module.lectures.legend.knownCount", { count: known })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Swatch className="bg-accent" />
            {t("module.lectures.legend.rotation", { count: inRotation - learned })}
          </span>
        </div>
      </div>
    </section>
  );
}

function chapterStatus(c: ChapterProgress, next: boolean): "done" | "progress" | "next" | null {
  const covered = c.inRotation + c.known;
  if (c.total > 0 && covered >= c.total) return "done";
  if (covered > 0) return "progress";
  return next ? "next" : null;
}

/** Chapters with a small bar each (learned, in rotation, known) and a button to start a lecture. */
function ChapterList({ module }: { module: ModuleDetail }) {
  const t = useT();
  const start = useStartLecture(module.id);
  return (
    <section className="flex flex-col rounded-lg border bg-card" aria-label={t("module.lectures.chapters")}>
      {module.chapters.map((c) => {
        const status = chapterStatus(c, c.id === module.nextChapterId);
        return (
          <div
            key={c.id}
            className="grid grid-cols-[1.5rem_1fr_auto] items-center gap-x-3 gap-y-1.5 border-t px-4 py-3 first:border-t-0 md:grid-cols-[1.75rem_1fr_12rem_6rem_auto] md:px-5"
            data-testid="lecture-chapter"
          >
            <span className="type-small text-muted-foreground tabular-nums">{c.number}</span>
            <span className="min-w-0 truncate font-semibold">{c.title}</span>
            <div
              className="col-span-3 col-start-1 row-start-2 flex h-1.5 overflow-hidden rounded-full bg-muted md:col-span-1 md:col-start-auto md:row-start-auto"
              aria-hidden
            >
              <i className="block h-full bg-rate-good" style={{ width: `${pct(c.learned, c.total)}%` }} />
              <i
                className="block h-full bg-primary"
                style={{ width: `${pct(c.inRotation - c.learned, c.total)}%` }}
              />
              <i className="block h-full hatch" style={{ width: `${pct(c.known, c.total)}%` }} />
            </div>
            <span className="type-small text-muted-foreground max-md:hidden md:text-right">
              {status && t(`module.lectures.status.${status}`)}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              disabled={start.isPending || c.total === 0}
              aria-label={t("module.lectures.chapterStart", { chapter: c.title })}
              title={t("module.lectures.chapterStart", { chapter: c.title })}
              onClick={() => start.mutate({ outlineNodeId: c.id })}
            >
              <Play aria-hidden />
            </Button>
          </div>
        );
      })}
    </section>
  );
}

/** A module that unlocks concepts: the next lecture, the two progress bars and the chapters. */
export function ModuleLectures({ module }: { module: ModuleDetail }) {
  const t = useT();
  const start = useStartLecture(module.id);
  const next = module.chapters.find((c) => c.id === module.nextChapterId);
  return (
    <div className="flex flex-col gap-4" data-testid="module-lectures">
      <div className="flex flex-wrap items-center gap-2">
        {next &&
          (module.continueLectureId ? (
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
          ))}
        <Button variant="outline" asChild>
          <Link to="/flashcards/review">{t("module.lectures.review")}</Link>
        </Button>
        {start.isError && <span className="type-small text-rate-again">{t("module.saveError")}</span>}
      </div>
      <ProgressBars progress={module.progress} />
      <ChapterList module={module} />
      <p className="type-small text-muted-foreground">{t("module.lectures.note")}</p>
    </div>
  );
}
