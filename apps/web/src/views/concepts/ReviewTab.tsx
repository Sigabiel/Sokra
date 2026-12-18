import type { ConceptMatchDto, ConceptMatchState, ConceptSummary } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronDown, LoaderCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useIntl } from "react-intl";
import { MathText } from "@/components/MathText.tsx";
import { Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useInvalidateConcepts } from "./ConceptDetail.tsx";
import { useConceptsSearch } from "./ConceptsView.tsx";

/** Polls while a check runs, so suggestions show up when it is done. */
function useMatches() {
  return useQuery({
    queryKey: ["concepts", "matches"],
    queryFn: api.conceptMatches,
    refetchInterval: (query) => (query.state.data?.state === "running" ? 1500 : false),
  });
}

function useCheck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: api.checkConceptMatches,
    onSuccess: (state) => queryClient.setQueryData(["concepts", "matches"], state),
  });
}

function pairLabel(m: ConceptMatchDto) {
  return `${m.a.name} ↔ ${m.b.name}`;
}

function List() {
  const t = useT();
  const intl = useIntl();
  const [search] = useConceptsSearch();
  const matches = useMatches();
  const check = useCheck();
  const data = matches.data;
  const selected = search.id ?? data?.matches[0]?.id;
  const running = data?.state === "running" || check.isPending;
  return (
    <>
      <p className="px-1 type-small text-muted-foreground">{t("concepts.review.intro")}</p>
      <ul className="flex flex-col gap-0.5">
        {data?.matches.map((m) => (
          <li key={m.id}>
            <Link
              to="/concepts"
              search={{ tab: "review", id: m.id }}
              aria-current={m.id === selected ? "true" : undefined}
              data-testid="match-item"
              className={cn(
                "flex flex-col gap-0.5 rounded-md px-2.5 py-2 hover:bg-muted",
                m.id === selected && "bg-accent hover:bg-accent",
              )}
            >
              <span className="truncate">{pairLabel(m)}</span>
              <span className="flex items-center gap-1.5 type-small text-muted-foreground">
                <span
                  className={cn("size-1.5 rounded-full", m.kind === "same" ? "bg-concept" : "bg-line-strong")}
                />
                {t(`concepts.review.kindShort.${m.kind}`)} · {t(`concepts.review.confidence.${m.confidence}`)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-2 rounded-lg border bg-card p-3">
        <span className="type-small text-muted-foreground">
          {data?.state === "error"
            ? data.error
            : data?.checkedAt
              ? t("concepts.review.lastChecked", {
                  time: intl.formatDate(data.checkedAt, { dateStyle: "medium", timeStyle: "short" }),
                  count: data.concepts,
                })
              : t("concepts.review.neverChecked")}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={running || !data?.available}
          onClick={() => check.mutate()}
          title={data?.available ? undefined : t("concepts.review.noModel")}
        >
          {running ? <LoaderCircle aria-hidden className="animate-spin" /> : <RefreshCw aria-hidden />}
          {running ? t("concepts.review.checking") : t("concepts.review.check")}
        </Button>
        {data && !data.available && (
          <span className="type-small text-muted-foreground">{t("concepts.review.noModel")}</span>
        )}
      </div>
    </>
  );
}

function Detail() {
  const t = useT();
  const [search, setSearch] = useConceptsSearch();
  const matches = useMatches();
  const list = matches.data?.matches ?? [];
  const index = Math.max(
    0,
    list.findIndex((m) => m.id === search.id),
  );
  const match = list[index];
  if (!matches.data) return null;
  if (!match)
    return (
      <div className="p-10">
        <Placeholder>
          {matches.data.state === "running" ? t("concepts.review.checking") : t("concepts.review.empty")}
        </Placeholder>
      </div>
    );
  const next = list[index + 1];
  return (
    <MatchDetail
      key={match.id}
      match={match}
      position={index + 1}
      total={list.length}
      onDecided={(state) => {
        const following = state.matches.find((m) => m.id === next?.id) ?? state.matches[0];
        void setSearch({ id: following?.id }, true);
      }}
      onSkip={() => next && setSearch({ id: next.id }, true)}
      upcoming={list.slice(index + 1, index + 3)}
    />
  );
}

function MatchDetail({
  match,
  position,
  total,
  onDecided,
  onSkip,
  upcoming,
}: {
  match: ConceptMatchDto;
  position: number;
  total: number;
  onDecided: (state: ConceptMatchState) => void;
  onSkip: () => void;
  upcoming: ConceptMatchDto[];
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateConcepts();
  const [keep, setKeep] = useState<"a" | "b">("a");
  const decide = useMutation({
    mutationFn: (body: Parameters<typeof api.decideConceptMatch>[1]) =>
      api.decideConceptMatch(match.id, body),
    onSuccess: (state) => {
      queryClient.setQueryData(["concepts", "matches"], state);
      invalidate();
      onDecided(state);
    },
  });
  const same = match.kind === "same";
  const kept = keep === "a" ? match.a : match.b;
  const other = keep === "a" ? match.b : match.a;
  const aliases = [...new Set([other.name, ...match.a.aliases, ...match.b.aliases])].filter(
    (x) => x !== kept.name,
  );

  return (
    <div className="flex flex-col gap-5 px-4 pt-1 pb-8 md:px-9 md:py-7">
      <header className="flex flex-col items-start justify-between gap-4 md:flex-row">
        <div className="flex flex-col gap-1.5">
          <span className="type-label text-muted-foreground uppercase">
            {t("concepts.review.position", { position, total })}
          </span>
          <h2 className="type-title">
            {t(`concepts.review.question.${match.kind}`, { a: match.a.name, b: match.b.name })}
          </h2>
        </div>
        <Button variant="ghost" onClick={onSkip} disabled={position >= total}>
          {t("concepts.review.skip")}
        </Button>
      </header>

      {match.reason && (
        <section className="flex gap-3 rounded-lg border border-l-4 border-l-concept bg-card px-4 py-3">
          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-concept" />
          <p>
            <b>{t(`concepts.review.verdict.${match.kind}`)}</b> {match.reason}
          </p>
        </section>
      )}

      <RadioGroup
        value={keep}
        onValueChange={(v) => setKeep(v as "a" | "b")}
        className="grid grid-cols-1 gap-4 md:grid-cols-2"
        aria-label={t("concepts.keepName")}
      >
        {(["a", "b"] as const).map((side) => (
          <SummaryCard key={side} summary={match[side]} side={side} selectable={same} />
        ))}
      </RadioGroup>

      <section className="flex flex-col gap-3 rounded-lg border bg-card px-5 py-4">
        {same ? (
          <>
            <h3 className="type-heading">{t("concepts.review.afterMerge")}</h3>
            <p>
              {t("concepts.review.afterMergeBody", {
                name: kept.name,
                modules: [
                  ...new Set([...match.a.contexts, ...match.b.contexts].map((c) => c.moduleName)),
                ].join(", "),
                aliases: aliases.join(", ") || "–",
                cards: match.a.cards + match.b.cards,
              })}
            </p>
          </>
        ) : (
          <p>{t(`concepts.review.linkBody.${match.kind}`, { a: match.a.name, b: match.b.name })}</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {same ? (
            <>
              <Button disabled={decide.isPending} onClick={() => decide.mutate({ action: "merge", keep })}>
                {t("concepts.merge")}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" disabled={decide.isPending}>
                    {t("concepts.review.keepApart")}
                    <ChevronDown aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuItem onSelect={() => decide.mutate({ action: "link", type: "related" })}>
                    {t("concepts.relationType.related")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => decide.mutate({ action: "link", type: "is_a" })}>
                    {t("concepts.review.aIsB", { a: match.a.name, b: match.b.name })}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => decide.mutate({ action: "link", type: "is_a", reversed: true })}
                  >
                    {t("concepts.review.aIsB", { a: match.b.name, b: match.a.name })}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="outline"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ action: "reject" })}
              >
                {t("concepts.review.different")}
              </Button>
              <span className="ml-auto type-small text-muted-foreground">
                {t("concepts.review.differentHint")}
              </span>
            </>
          ) : (
            <>
              <Button
                disabled={decide.isPending}
                onClick={() =>
                  decide.mutate({ action: "link", type: match.kind as "prerequisite" | "is_a" | "related" })
                }
              >
                {t("concepts.review.addRelation")}
              </Button>
              {match.kind !== "related" && (
                <Button
                  variant="outline"
                  disabled={decide.isPending}
                  onClick={() =>
                    decide.mutate({
                      action: "link",
                      type: match.kind as "prerequisite" | "is_a",
                      reversed: true,
                    })
                  }
                >
                  {t("concepts.review.otherWay")}
                </Button>
              )}
              <Button
                variant="outline"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ action: "reject" })}
              >
                {t("concepts.review.notRelated")}
              </Button>
            </>
          )}
          {decide.isError && <span className="text-destructive">{decide.error.message}</span>}
        </div>
      </section>

      {upcoming.length > 0 && (
        <section className="flex flex-col gap-2">
          <span className="type-label text-muted-foreground uppercase">{t("concepts.review.next")}</span>
          {upcoming.map((m) => (
            <Link
              key={m.id}
              to="/concepts"
              search={{ tab: "review", id: m.id }}
              className="flex items-center gap-3 rounded-lg border bg-card px-4 py-2.5 hover:bg-muted"
            >
              <span
                className={cn("size-1.5 rounded-full", m.kind === "same" ? "bg-concept" : "bg-line-strong")}
              />
              <span className="flex-1">{pairLabel(m)}</span>
              <span className="type-small text-muted-foreground">
                {t(`concepts.review.kindShort.${m.kind}`)} · {t(`concepts.review.confidence.${m.confidence}`)}
              </span>
              <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>
          ))}
        </section>
      )}
    </div>
  );
}

function SummaryCard({
  summary,
  side,
  selectable,
}: {
  summary: ConceptSummary;
  side: "a" | "b";
  selectable: boolean;
}) {
  const t = useT();
  return (
    <article className="flex flex-col gap-2.5 rounded-lg border bg-card px-5 py-4" data-testid="match-side">
      {selectable && (
        <div className="flex items-center gap-2">
          <RadioGroupItem id={`keep-${side}`} value={side} />
          <Label htmlFor={`keep-${side}`} className="font-normal text-muted-foreground">
            {t("concepts.review.keepThisName")}
          </Label>
        </div>
      )}
      <Link to="/concepts" search={{ id: summary.id }} className="type-heading hover:underline">
        {summary.name}
      </Link>
      {summary.shortDefinition && <MathText text={summary.shortDefinition} className="type-reading" />}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 type-small">
        {summary.contexts.map((c) => (
          <div key={c.moduleName} className="contents">
            <dt className="text-muted-foreground">{t("sessions.module")}</dt>
            <dd>{c.chapter ? `${c.moduleName} · ${c.chapter}` : c.moduleName}</dd>
            {c.notation && (
              <>
                <dt className="text-muted-foreground">{t("concepts.notation")}</dt>
                <dd>
                  <MathText text={c.notation} />
                </dd>
              </>
            )}
          </div>
        ))}
        <dt className="text-muted-foreground">{t("concepts.aliases")}</dt>
        <dd>{summary.aliases.join(", ") || "–"}</dd>
        <dt className="text-muted-foreground">{t("concepts.cardsLabel")}</dt>
        <dd>{summary.cards}</dd>
      </dl>
    </article>
  );
}

export const ReviewTab = { List, Detail };
