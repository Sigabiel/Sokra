import type { ResearchModuleInput, ResearchPlan, ResearchRunDetail, ResearchSource } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check, Pencil, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { PageDialog } from "@/views/material/documents.tsx";
import { InlineInput } from "@/views/modules/InlineInput.tsx";
import { RowMenu } from "@/views/modules/OutlineEditor.tsx";
import { useFormat } from "@/views/settings/format.ts";
import { useMinutes } from "./ProgressScreen.tsx";
import { SourceChip } from "./parts.tsx";

/** Chapter sources shown as chips before "+N". */
const CHIPS = 4;

interface DraftConcept {
  key: string;
  ref: { chapter: number; concept: number } | null;
  name: string;
  known: boolean;
  definition: string;
  sources: ResearchSource[];
}

interface DraftChapter {
  key: string;
  title: string;
  summary: string;
  concepts: DraftConcept[];
}

/** Sources of a chapter: the pages its concepts cite, each page once. */
function chapterSources(chapter: DraftChapter): ResearchSource[] {
  const seen = new Map<string, ResearchSource>();
  for (const c of chapter.concepts)
    for (const s of c.sources) if (!seen.has(s.documentId)) seen.set(s.documentId, s);
  return [...seen.values()];
}

/**
 * The plan as the learner edits it. What they said they know is pre-marked; known names from the
 * interview that no chapter covers go into a chapter of their own, so they become concepts too.
 */
function draftOf(plan: ResearchPlan, knownTitle: string): DraftChapter[] {
  const chapters: DraftChapter[] = plan.chapters.map((ch, i) => ({
    key: `c${i}`,
    title: ch.title,
    summary: ch.summary,
    concepts: ch.concepts.map((c, j) => ({
      key: `c${i}.${j}`,
      ref: { chapter: i, concept: j },
      name: c.name,
      known: c.known,
      definition: c.shortDefinition || c.definitionInContext,
      sources: c.sources,
    })),
  }));
  const covered = new Set(plan.chapters.flatMap((ch) => ch.concepts.map((c) => c.name.toLowerCase())));
  const rest = plan.known.filter((k) => !covered.has(k.toLowerCase()));
  if (rest.length)
    chapters.push({
      key: "known",
      title: knownTitle,
      summary: "",
      concepts: rest.map((name, j) => ({
        key: `k${j}`,
        ref: null,
        name,
        known: true,
        definition: "",
        sources: [],
      })),
    });
  return chapters;
}

function ConceptRow({
  concept,
  onChange,
  onRemove,
  onOpen,
}: {
  concept: DraftConcept;
  onChange: (next: Partial<DraftConcept>) => void;
  onRemove: () => void;
  onOpen: (source: ResearchSource) => void;
}) {
  const t = useT();
  const [renaming, setRenaming] = useState(false);
  return (
    <li
      className={cn(
        "group grid grid-cols-1 gap-x-4 gap-y-1.5 border-t px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_auto] md:px-5",
        concept.known && "bg-muted/50",
      )}
      data-testid="review-concept"
      data-known={concept.known}
    >
      {renaming ? (
        <InlineInput
          label={t("research.review.conceptName")}
          initial={concept.name}
          onSave={(name) => {
            onChange({ name });
            setRenaming(false);
          }}
          onCancel={() => setRenaming(false)}
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <span className={cn("font-semibold", concept.known && "text-muted-foreground")}>
            {concept.name}
          </span>
          {concept.known && <Badge variant="secondary">{t("research.review.knownBadge")}</Badge>}
          <Button
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            aria-label={t("research.review.renameConcept", { name: concept.name })}
            onClick={() => setRenaming(true)}
          >
            <Pencil aria-hidden />
          </Button>
        </span>
      )}
      <span className="flex items-start gap-1.5 max-md:order-last md:row-span-3">
        {concept.known ? (
          <Button variant="outline" size="sm" onClick={() => onChange({ known: false })}>
            <Undo2 aria-hidden />
            {t("research.review.learnAnyway")}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => onChange({ known: true })}>
            <Check aria-hidden />
            {t("research.review.knowThis")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          aria-label={t("research.review.removeConcept", { name: concept.name })}
          onClick={onRemove}
        >
          <X aria-hidden />
          {t("research.review.remove")}
        </Button>
      </span>
      {concept.definition ? (
        <span className="type-small text-muted-foreground">{concept.definition}</span>
      ) : (
        <span className="type-small text-muted-foreground italic">{t("research.review.noDefinition")}</span>
      )}
      {concept.sources.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {concept.sources.map((s) => (
            <SourceChip
              key={s.sectionId}
              site={s.site}
              trust={s.trust}
              title={s.title}
              onOpen={() => onOpen(s)}
            />
          ))}
        </span>
      )}
    </li>
  );
}

export function ReviewScreen({
  run,
  onShowResearch,
}: {
  run: ResearchRunDetail;
  onShowResearch: () => void;
}) {
  const t = useT();
  const format = useFormat();
  const minutes = useMinutes(run);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const plan = useQuery({ queryKey: ["research", run.id, "plan"], queryFn: () => api.researchPlan(run.id) });
  const [chapters, setChapters] = useState<DraftChapter[] | null>(null);
  const [selected, setSelected] = useState(0);
  const [renaming, setRenaming] = useState(false);
  const [open, setOpen] = useState<ResearchSource | null>(null);
  const knownTitle = t("research.review.knownChapter");

  useEffect(() => {
    if (plan.data && !chapters) setChapters(draftOf(plan.data, knownTitle));
  }, [plan.data, chapters, knownTitle]);

  const create = useMutation({
    mutationFn: (input: ResearchModuleInput) => api.createResearchModule(run.id, input),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["research"] });
      void queryClient.invalidateQueries({ queryKey: ["modules"] });
      void queryClient.invalidateQueries({ queryKey: ["module", result.moduleId] });
      void queryClient.invalidateQueries({ queryKey: ["concepts"] });
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
      navigate({ to: "/modules/$moduleId", params: { moduleId: result.moduleId } });
    },
  });

  if (!chapters) return <div className="h-96 w-full rounded-lg shimmer bg-card" />;

  const current = chapters[Math.min(selected, chapters.length - 1)];
  const index = chapters.indexOf(current as DraftChapter);
  const concepts = chapters.flatMap((c) => c.concepts);
  const sources = new Set(concepts.flatMap((c) => c.sources.map((s) => s.documentId)));
  const known = concepts.filter((c) => c.known).length;
  const empty = concepts.length === 0;

  const update = (fn: (draft: DraftChapter[]) => DraftChapter[]) =>
    setChapters((prev) => (prev ? fn(prev) : prev));
  const updateChapter = (i: number, next: Partial<DraftChapter>) =>
    update((all) => all.map((ch, k) => (k === i ? { ...ch, ...next } : ch)));
  const updateConcept = (key: string, next: Partial<DraftConcept>) =>
    update((all) =>
      all.map((ch) => ({ ...ch, concepts: ch.concepts.map((c) => (c.key === key ? { ...c, ...next } : c)) })),
    );
  const moveChapter = (i: number, direction: "up" | "down") => {
    const j = direction === "up" ? i - 1 : i + 1;
    update((all) => {
      const next = [...all];
      const [a, b] = [next[i], next[j]];
      if (!a || !b) return all;
      next[i] = b;
      next[j] = a;
      return next;
    });
    if (selected === i) setSelected(j);
  };
  const removeChapter = (i: number) => {
    update((all) => all.filter((_, k) => k !== i));
    setSelected((s) => Math.max(0, s > i ? s - 1 : Math.min(s, chapters.length - 2)));
  };
  const submit = () =>
    create.mutate({
      chapters: chapters
        .filter((ch) => ch.concepts.length > 0)
        .map((ch) => ({
          title: ch.title,
          concepts: ch.concepts.map((c) => ({ ref: c.ref, name: c.name, known: c.known })),
        })),
    });

  const currentSources = current ? chapterSources(current) : [];
  return (
    <div className="flex flex-col gap-5" data-testid="research-review">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex max-w-[780px] flex-col gap-1.5">
          <p className="type-small text-muted-foreground">
            {t("research.ready.detail", {
              chapters: chapters.length,
              concepts: concepts.length,
              sources: sources.size,
              minutes,
              cost: format.usd(run.costUsd),
            })}
          </p>
          <p className="type-small text-muted-foreground">{t("research.review.intro")}</p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="ghost" onClick={onShowResearch}>
            {t("research.review.showResearch")}
          </Button>
          <Button onClick={submit} disabled={empty || create.isPending} data-testid="create-module">
            {t("research.review.create")}
          </Button>
        </div>
      </div>
      {create.isError && <p className="type-small text-rate-again">{t("research.error.generic")}</p>}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 type-small" data-testid="review-counts">
        {(
          [
            ["research.review.count.chapters", chapters.length],
            ["research.review.count.concepts", concepts.length],
            ["research.review.count.sources", sources.size],
            ["research.review.count.known", known],
          ] as const
        ).map(([key, count]) => (
          <div key={key} className="flex items-baseline gap-1.5">
            <dt className="text-muted-foreground">{t(key)}</dt>
            <dd className="font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <section
          className="flex flex-col rounded-lg border bg-card py-2"
          aria-label={t("research.review.chapters")}
        >
          <ol>
            {chapters.map((ch, i) => (
              <li
                key={ch.key}
                className={cn(
                  "group flex items-center gap-1 border-l-3 border-transparent pr-2",
                  i === index && "border-primary bg-accent",
                )}
              >
                <button
                  type="button"
                  className="grid min-w-0 flex-1 grid-cols-[24px_minmax(0,1fr)_auto] items-baseline gap-2 py-2.5 pl-4 text-left"
                  aria-current={i === index}
                  onClick={() => {
                    setSelected(i);
                    setRenaming(false);
                  }}
                  data-testid="review-chapter"
                >
                  <span className="type-mono text-muted-foreground">{i + 1}</span>
                  <span className={cn("truncate", i === index && "font-semibold")}>{ch.title}</span>
                  <span className="type-small whitespace-nowrap text-muted-foreground tabular-nums">
                    {t("research.review.chapterCounts", {
                      concepts: ch.concepts.length,
                      sources: chapterSources(ch).length,
                    })}
                  </span>
                </button>
                <RowMenu
                  label={t("research.review.chapterActions", { chapter: ch.title })}
                  first={i === 0}
                  last={i === chapters.length - 1}
                  onRename={() => {
                    setSelected(i);
                    setRenaming(true);
                  }}
                  onMove={(direction) => moveChapter(i, direction)}
                  onDelete={() => removeChapter(i)}
                />
              </li>
            ))}
          </ol>
          {run.brief.later.length > 0 && (
            <div className="mt-2 flex flex-col gap-1 border-t px-4 pt-3 pb-1 type-small">
              <span className="type-label tracking-[.02em] text-muted-foreground uppercase">
                {t("research.brief.later")}
              </span>
              <span className="text-muted-foreground">{run.brief.later.join(" · ")}</span>
            </div>
          )}
          {plan.data && plan.data.dropped.length > 0 && (
            <details className="mt-2 border-t px-4 pt-3 pb-1 type-small">
              <summary className="cursor-pointer text-muted-foreground">
                {t("research.review.dropped", { count: plan.data.dropped.length })}
              </summary>
              <ul className="mt-1.5 flex flex-col gap-1">
                {plan.data.dropped.map((d) => (
                  <li key={d.name}>
                    <span className="font-medium">{d.name}</span>
                    <span className="text-muted-foreground"> · {d.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        {current ? (
          <section className="overflow-hidden rounded-lg border bg-card" aria-label={current.title}>
            <div className="flex flex-col gap-2.5 px-5 py-4">
              {renaming ? (
                <InlineInput
                  label={t("research.review.chapterName")}
                  initial={current.title}
                  onSave={(title) => {
                    updateChapter(index, { title });
                    setRenaming(false);
                  }}
                  onCancel={() => setRenaming(false)}
                />
              ) : (
                <h2 className="type-heading">
                  {index + 1} · {current.title}
                </h2>
              )}
              {current.summary && <p className="type-reading text-[15px] leading-6">{current.summary}</p>}
              {currentSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" data-testid="review-chapter-sources">
                  {currentSources.slice(0, CHIPS).map((s) => (
                    <SourceChip
                      key={s.sectionId}
                      site={s.site}
                      trust={s.trust}
                      title={s.title}
                      onOpen={() => setOpen(s)}
                    />
                  ))}
                  {currentSources.length > CHIPS && (
                    <span className="type-small text-muted-foreground">+{currentSources.length - CHIPS}</span>
                  )}
                </div>
              )}
            </div>
            {current.concepts.length === 0 ? (
              <p className="border-t px-5 py-4 type-small text-muted-foreground">
                {t("research.review.noConcepts")}
              </p>
            ) : (
              <ul>
                {current.concepts.map((c) => (
                  <ConceptRow
                    key={c.key}
                    concept={c}
                    onChange={(next) => updateConcept(c.key, next)}
                    onRemove={() =>
                      updateChapter(index, { concepts: current.concepts.filter((x) => x.key !== c.key) })
                    }
                    onOpen={setOpen}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : (
          <p className="rounded-lg border bg-card px-5 py-4 text-muted-foreground">
            {t("research.review.empty")}
          </p>
        )}
      </div>
      {open && (
        <PageDialog
          doc={{ id: open.documentId, title: open.title, url: open.url }}
          page={open.page ?? 1}
          quote={open.quote}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
