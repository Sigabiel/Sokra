import {
  CARD_FILTER_STATES,
  CARD_SORTS,
  type CardBulkInput,
  type CardDto,
  type CardFilterState,
  type CardSort,
} from "@sokra/shared";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, LoaderCircle, Play, Plus, Search, Sparkles } from "lucide-react";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { appBarIcon } from "@/components/AppBar.tsx";
import { Combobox } from "@/components/Combobox.tsx";
import { MathText } from "@/components/MathText.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { flyCardsToFlashcards } from "@/lib/cardFlight.ts";
import { celebrationsOn } from "@/lib/particles.ts";
import { cn } from "@/lib/utils.ts";
import type { EditCardsSearch } from "@/router.tsx";
import { CardEditor, moduleConcepts } from "./CardEditor.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { CardStateBadge, ConceptChip, formatInterval, proposeErrorText, useProposeCards } from "./shared.tsx";

const ALL = "all";
const NONE = "none";
const PAGE = 50;
/** Open-row id of a card that is being written and not saved yet. */
const NEW = "new";

/** One card per line; on phones the question wraps and concept, state and due date go below it. */
const GRID =
  "grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-x-3 md:grid-cols-[2rem_minmax(0,1fr)_13rem_7rem_7.5rem_1.5rem]";

/**
 * All cards as a compact list: search and filters on top, one line per card, a card opens in place
 * for editing, and selected cards can be changed together.
 */
/** The filters look like chips on phones. */
const FILTER_CHIP = "max-md:h-9! max-md:w-auto max-md:rounded-full max-md:bg-card";

export function EditCardsView() {
  const t = useT();
  const search = useSearch({ from: "/flashcards/edit" });
  const { sessionId, moduleId, conceptId, q } = search;
  const state: CardFilterState = search.state ?? "all";
  const sort: CardSort = search.sort ?? "due";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setSearch = (patch: Partial<EditCardsSearch>) =>
    navigate({ to: "/flashcards/edit", search: { ...search, ...patch }, replace: true });

  const [text, setText] = useState(q ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((q ?? "") !== text) void setSearch({ q: text || undefined });
    }, 250);
    return () => clearTimeout(timer);
  });

  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const session = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => api.session(sessionId ?? ""),
    enabled: Boolean(sessionId),
  });
  const filters = { moduleId, conceptId, sessionId, state, sort, q };
  const pages = useInfiniteQuery({
    queryKey: ["cards", "page", filters],
    queryFn: ({ pageParam }) => api.cardPage({ ...filters, offset: pageParam, limit: PAGE }),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.cards.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    placeholderData: (previous) => previous,
  });
  const first = pages.data?.pages[0];
  const cards = useMemo(() => pages.data?.pages.flatMap((p) => p.cards) ?? [], [pages.data]);
  const total = first?.total ?? 0;
  const proposals = useQuery({
    queryKey: ["cards", "list", "proposed", moduleId ?? null, sessionId ?? null],
    queryFn: () => api.cards({ moduleId, sessionId, status: ["proposed"] }),
  });

  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, CardDto>>(new Map());
  const [cursor, setCursor] = useState(0);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const sentinel = useRef<HTMLDivElement>(null);
  const filterKey = JSON.stringify(filters);
  // A new filter starts a new selection; cards that are no longer shown should not be changed by accident.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on filter change only
  useEffect(() => {
    setSelected(new Map());
    setCursor(0);
  }, [filterKey]);

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = pages;
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const animate = celebrationsOn(useStreakSettings().animations);
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["streak"] });
    return queryClient.invalidateQueries({ queryKey: ["cards"] });
  };
  const propose = useProposeCards();
  const acceptAll = useMutation({
    mutationFn: () => api.acceptCards((proposals.data ?? []).map((c) => c.id)),
    onMutate: () => {
      if (animate) flyCardsToFlashcards((proposals.data ?? []).map((c) => c.id));
    },
    onSuccess: refresh,
  });

  const newModuleId =
    moduleId ?? session.data?.moduleId ?? modules.data?.find((m) => !m.archivedAt)?.id ?? null;
  const allSelected = cards.length > 0 && cards.every((c) => selected.has(c.id));
  const someSelected = cards.some((c) => selected.has(c.id));

  function toggle(card: CardDto) {
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(card.id)) next.delete(card.id);
      else next.set(card.id, card);
      return next;
    });
  }

  function focusRow(index: number) {
    const i = Math.max(0, Math.min(cards.length - 1, index));
    setCursor(i);
    rows.current[i]?.focus();
  }

  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  const deleteMany = useMutation({
    mutationFn: (ids: string[]) => api.bulkCards({ action: "delete", ids }),
    onSuccess: () => {
      setSelected(new Map());
      setOpen(null);
      void refresh();
    },
  });

  function onRowKey(e: KeyboardEvent, card: CardDto, index: number) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowDown") focusRow(index + 1);
    else if (e.key === "ArrowUp") focusRow(index - 1);
    else if (e.key === "Enter") setOpen(open === card.id ? null : card.id);
    else if (e.key === " ") toggle(card);
    else if (e.key === "Escape" && open === card.id) setOpen(null);
    else if (e.key === "Delete" || e.key === "Backspace")
      setConfirmDeleteIds(selected.size > 0 ? [...selected.keys()] : [card.id]);
    else return;
    e.preventDefault();
  }

  const moduleOptions = (modules.data ?? [])
    .filter((m) => !m.archivedAt)
    .map((m) => ({ value: m.id, label: m.name }));
  const title = sessionId
    ? t("editCards.fromSession", { title: session.data?.title ?? "" })
    : t("view.editCards.title");
  const filtered = Boolean(conceptId || q || state !== "all");
  const proposalCount = proposals.data?.length ?? 0;

  return (
    <Page
      title={title}
      back="/flashcards"
      description={t("editCards.summary", { count: first?.all ?? 0 })}
      mobileActions={
        !sessionId && (
          <Button
            variant="ghost"
            size="icon"
            className={appBarIcon}
            aria-label={t("editCards.new")}
            onClick={() => setOpen(NEW)}
            disabled={!newModuleId}
          >
            <Plus className="text-primary" aria-hidden />
          </Button>
        )
      }
      actions={
        <>
          {sessionId && (
            <Button variant="outline" onClick={() => propose.mutate(sessionId)} disabled={propose.isPending}>
              {propose.isPending ? (
                <LoaderCircle aria-hidden className="animate-spin" />
              ) : (
                <Sparkles aria-hidden />
              )}
              {propose.isPending ? t("cards.proposing") : t("cards.proposeMore")}
            </Button>
          )}
          <Button variant="outline" onClick={() => setOpen(NEW)} disabled={!newModuleId}>
            <Plus aria-hidden />
            {t("editCards.new")}
          </Button>
          <Button asChild>
            <Link to="/flashcards/review" search={moduleId ? { moduleId } : {}}>
              <Play aria-hidden />
              {t("editCards.startReview")}
            </Link>
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 md:-mt-4">
        {propose.isError && <p className="text-destructive">{proposeErrorText(propose.error, t)}</p>}
        {proposalCount > 0 && state !== "proposed" && (
          <ProposalBanner
            proposals={proposals.data ?? []}
            onShow={() => setSearch({ state: "proposed" })}
            onAcceptAll={() => acceptAll.mutate()}
            busy={acceptAll.isPending}
          />
        )}

        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center">
          <div className="relative flex min-w-48 flex-1 items-center">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
            />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("editCards.search")}
              aria-label={t("editCards.search")}
              className="pl-8 max-md:h-11"
            />
          </div>
          {/* Phones: the filters scroll sideways in one row. */}
          <div className="chip-row md:contents max-md:*:shrink-0">
            {!sessionId && (
              <Combobox
                aria-label={t("sessions.module")}
                value={moduleId ?? ALL}
                onChange={(v) => setSearch({ moduleId: v === ALL ? undefined : v, conceptId: undefined })}
                options={[{ value: ALL, label: t("editCards.allModules") }, ...moduleOptions]}
                className={cn(FILTER_CHIP, "w-40", moduleId && "border-primary/50")}
              />
            )}
            <Combobox
              aria-label={t("cards.concept")}
              value={conceptId ?? ALL}
              onChange={(v) => setSearch({ conceptId: v === ALL ? undefined : v })}
              options={[
                { value: ALL, label: t("editCards.allConcepts") },
                ...(first?.facets.concepts ?? []).map((c) => ({
                  value: c.id,
                  label: c.name,
                  hint: t("editCards.count", { count: c.count }),
                })),
              ]}
              searchPlaceholder={t("cards.searchConcept")}
              className={cn(FILTER_CHIP, "w-40", conceptId && "border-primary/50")}
            />
            <Select
              value={state}
              onValueChange={(v) => setSearch({ state: v === ALL ? undefined : (v as CardFilterState) })}
            >
              <SelectTrigger
                aria-label={t("editCards.state")}
                className={cn(FILTER_CHIP, "w-36", state !== "all" && "border-primary/50")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CARD_FILTER_STATES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`editCards.filterState.${s}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!sessionId && (first?.facets.sessions.length ?? 0) > 0 && (
              <Combobox
                aria-label={t("editCards.meta.session")}
                value={ALL}
                onChange={(v) =>
                  v !== ALL && navigate({ to: "/flashcards/edit", search: { ...search, sessionId: v } })
                }
                options={[
                  { value: ALL, label: t("editCards.allSessions") },
                  ...(first?.facets.sessions ?? []).map((s) => ({
                    value: s.id,
                    label: s.title,
                    hint: t("editCards.count", { count: s.count }),
                  })),
                ]}
                className={cn(FILTER_CHIP, "w-40")}
              />
            )}
            {sessionId && (
              <Button variant="outline" onClick={() => setSearch({ sessionId: undefined })}>
                {t("editCards.allSessions")}
              </Button>
            )}
            <Select
              value={sort}
              onValueChange={(v) => setSearch({ sort: v === "due" ? undefined : (v as CardSort) })}
            >
              <SelectTrigger aria-label={t("editCards.sort")} className={cn(FILTER_CHIP, "w-40")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CARD_SORTS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`editCards.sortBy.${s}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {selected.size > 0 && (
          <BulkBar
            selected={[...selected.values()]}
            moduleOptions={moduleOptions}
            onClear={() => setSelected(new Map())}
            onDelete={() => setConfirmDeleteIds([...selected.keys()])}
            onDone={() => {
              setSelected(new Map());
              void refresh();
            }}
          />
        )}

        {pages.isSuccess && total === 0 && open !== NEW ? (
          <Placeholder>
            <div className="flex flex-col items-center gap-3">
              <p>
                {filtered
                  ? t("editCards.noMatch")
                  : sessionId
                    ? t("editCards.noneFromSession")
                    : t("editCards.none")}
              </p>
              {sessionId && !filtered && (
                <Button onClick={() => propose.mutate(sessionId)} disabled={propose.isPending}>
                  {propose.isPending ? (
                    <LoaderCircle aria-hidden className="animate-spin" />
                  ) : (
                    <Sparkles aria-hidden />
                  )}
                  {propose.isPending ? t("cards.proposing") : t("cards.propose")}
                </Button>
              )}
            </div>
          </Placeholder>
        ) : (
          <section
            aria-label={t("editCards.list")}
            className="bleed! overflow-hidden rounded-lg border bg-card max-md:bg-transparent"
          >
            <div
              className={cn(
                GRID,
                "border-b bg-muted/60 px-4 py-2 type-label text-muted-foreground max-md:hidden",
              )}
            >
              <span className="flex">
                <Checkbox
                  checked={allSelected ? true : someSelected ? "indeterminate" : false}
                  onCheckedChange={() =>
                    setSelected(allSelected ? new Map() : new Map(cards.map((c) => [c.id, c])))
                  }
                  aria-label={t("editCards.selectAll", { count: cards.length })}
                />
              </span>
              <span>{t("editCards.col.question")}</span>
              <span className="max-md:hidden">{t("cards.concept")}</span>
              <span className="max-md:hidden">{t("editCards.state")}</span>
              <span className="max-md:hidden">{t("editCards.col.due")}</span>
              <span className="max-md:hidden" />
            </div>
            {open === NEW && (
              <CardEditor
                key={NEW}
                card={null}
                moduleId={newModuleId}
                onClose={() => setOpen(null)}
                onSaved={() => {
                  setOpen(null);
                  void refresh();
                }}
              />
            )}
            {cards.map((card, i) => (
              <div key={card.id} className="contents">
                <CardRow
                  card={card}
                  ref={(el) => {
                    rows.current[i] = el;
                  }}
                  open={open === card.id}
                  selected={selected.has(card.id)}
                  focusable={i === cursor}
                  showModule={!moduleId && !sessionId && moduleOptions.length > 1}
                  onToggleOpen={() => {
                    setCursor(i);
                    setOpen(open === card.id ? null : card.id);
                  }}
                  onToggleSelect={() => toggle(card)}
                  onKeyDown={(e) => onRowKey(e, card, i)}
                />
                {open === card.id && (
                  <CardEditor
                    key={`${card.id}:${card.front}:${card.back}:${card.conceptId}`}
                    card={card}
                    moduleId={card.moduleId}
                    onClose={() => {
                      setOpen(null);
                      rows.current[i]?.focus();
                    }}
                    onSaved={() => {
                      setOpen(null);
                      void refresh();
                    }}
                  />
                )}
              </div>
            ))}
            <div
              ref={sentinel}
              className="flex items-center gap-3 border-t bg-muted/40 px-4 py-2.5 type-small"
            >
              <span className="text-muted-foreground">
                {isFetchingNextPage ? (
                  <LoaderCircle aria-hidden className="inline size-4 animate-spin" />
                ) : (
                  t("editCards.matching", { count: total, all: first?.all ?? 0 })
                )}
              </span>
              <span className="ml-auto text-muted-foreground max-md:hidden">{t("editCards.keys")}</span>
            </div>
          </section>
        )}
      </div>
      <ConfirmDialog
        open={confirmDeleteIds !== null}
        onOpenChange={(o) => !o && setConfirmDeleteIds(null)}
        title={t("editCards.deleteManyTitle", { count: confirmDeleteIds?.length ?? 0 })}
        body={t("editCards.deleteBody")}
        action={t("editCards.delete")}
        onConfirm={() => confirmDeleteIds && deleteMany.mutate(confirmDeleteIds)}
      />
    </Page>
  );
}

function ProposalBanner({
  proposals,
  onShow,
  onAcceptAll,
  busy,
}: {
  proposals: CardDto[];
  onShow: () => void;
  onAcceptAll: () => void;
  busy: boolean;
}) {
  const t = useT();
  const intl = useIntl();
  const bySession = new Map<string, number>();
  for (const card of proposals) {
    const key = card.sessionTitle ?? t("editCards.noSession");
    bySession.set(key, (bySession.get(key) ?? 0) + 1);
  }
  const sessions = intl.formatList(
    [...bySession.entries()]
      .slice(0, 3)
      .map(([title, count]) => t("editCards.proposalSource", { title, count })),
    { type: "conjunction" },
  );
  return (
    <section
      aria-label={t("editCards.proposalsLabel")}
      className="flex flex-wrap items-center gap-3 rounded-lg border border-l-4 border-l-concept bg-concept-soft/40 px-4 py-2.5"
    >
      <span className="flex-1">{t("editCards.proposalsBanner", { count: proposals.length, sessions })}</span>
      <Button variant="ghost" size="sm" onClick={onShow}>
        {t("editCards.showProposals")}
      </Button>
      <Button size="sm" onClick={onAcceptAll} disabled={busy}>
        {t("editCards.acceptAll", { count: proposals.length })}
      </Button>
    </section>
  );
}

function CardRow({
  card,
  ref,
  open,
  selected,
  focusable,
  showModule,
  onToggleOpen,
  onToggleSelect,
  onKeyDown,
}: {
  card: CardDto;
  ref: (el: HTMLButtonElement | null) => void;
  open: boolean;
  selected: boolean;
  focusable: boolean;
  showModule: boolean;
  onToggleOpen: () => void;
  onToggleSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const t = useT();
  const intl = useIntl();
  const now = new Date();
  const due =
    card.status !== "active" || card.retiredAt
      ? "–"
      : new Date(card.schedule.due) <= now
        ? t("editCards.dueNow")
        : t("editCards.dueIn", { interval: formatInterval(intl, now, card.schedule.due) });
  return (
    <div
      data-testid="card-row"
      data-card-id={card.id}
      className={cn(
        GRID,
        "border-b px-4 last:border-b-0 hover:bg-muted/60 has-[button:focus-visible]:bg-muted",
        selected && "bg-accent/60 hover:bg-accent/70",
        open && "bg-muted",
      )}
    >
      <span className="flex">
        <Checkbox
          checked={selected}
          onCheckedChange={onToggleSelect}
          aria-label={t("editCards.select")}
          tabIndex={-1}
        />
      </span>
      <button
        ref={ref}
        type="button"
        tabIndex={focusable ? 0 : -1}
        aria-expanded={open}
        onClick={onToggleOpen}
        onKeyDown={onKeyDown}
        className="flex min-w-0 cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 py-3 text-left outline-none md:col-span-5 md:grid md:grid-cols-subgrid md:py-2"
      >
        <span className="flex min-w-0 items-baseline gap-2 max-md:basis-full">
          <MathText
            text={card.front.replace(/\s*\n\s*/g, " ")}
            className="min-w-0 truncate type-reading max-md:line-clamp-2 max-md:whitespace-normal [&_.katex-display]:my-0 [&_.katex-display]:inline"
          />
          {showModule && card.moduleName && (
            <span className="shrink-0 type-small text-muted-foreground max-md:hidden">{card.moduleName}</span>
          )}
        </span>
        <span className="min-w-0 truncate">
          {card.conceptName && <ConceptChip name={card.conceptName} />}
        </span>
        <span className="flex flex-wrap gap-1">
          <CardStateBadge card={card} />
          {card.kind === "definition" && <Badge variant="secondary">{t("editCards.definitionBadge")}</Badge>}
        </span>
        <span className="type-small text-muted-foreground tabular-nums">{due}</span>
        <span className="text-muted-foreground max-md:hidden">
          {open ? (
            <ChevronUp aria-hidden className="size-4" />
          ) : (
            <ChevronDown aria-hidden className="size-4" />
          )}
        </span>
      </button>
    </div>
  );
}

/** What can be done with several cards at once. Concepts only when all of them are in one module. */
function BulkBar({
  selected,
  moduleOptions,
  onClear,
  onDelete,
  onDone,
}: {
  selected: CardDto[];
  moduleOptions: { value: string; label: string }[];
  onClear: () => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const ids = selected.map((c) => c.id);
  const moduleIds = [...new Set(selected.map((c) => c.moduleId))];
  const sharedModule = moduleIds.length === 1 ? moduleIds[0] : null;
  const module = useQuery({
    queryKey: ["module", sharedModule],
    queryFn: () => api.module(sharedModule ?? ""),
    enabled: Boolean(sharedModule),
  });
  const [confirmReset, setConfirmReset] = useState(false);
  const animate = celebrationsOn(useStreakSettings().animations);
  const run = useMutation({
    mutationFn: (body: CardBulkInput) => api.bulkCards(body),
    onMutate: (body) => {
      if (animate && body.action === "accept")
        flyCardsToFlashcards(selected.filter((c) => c.status === "proposed").map((c) => c.id));
    },
    onSuccess: onDone,
  });
  const proposed = selected.filter((c) => c.status === "proposed").length;
  const active = selected.length - proposed;
  const dark =
    "border-background/25 bg-transparent text-background hover:bg-background/10 hover:text-background";

  return (
    <div
      role="toolbar"
      aria-label={t("editCards.bulk.label")}
      className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-background shadow-md"
    >
      <span className="mr-2 font-medium">{t("editCards.bulk.selected", { count: selected.length })}</span>
      {proposed > 0 && (
        <Button
          size="sm"
          variant="outline"
          className={dark}
          disabled={run.isPending}
          onClick={() => run.mutate({ action: "accept", ids })}
        >
          {t("editCards.bulk.accept", { count: proposed })}
        </Button>
      )}
      {sharedModule && (
        <Combobox
          value={null}
          placeholder={t("editCards.bulk.setConcept")}
          onChange={(v) => run.mutate({ action: "setConcept", ids, conceptId: v === NONE ? null : v })}
          options={[{ value: NONE, label: t("cards.noConcept") }, ...moduleConcepts(module.data)]}
          searchPlaceholder={t("cards.searchConcept")}
          className={cn(dark, "h-8 w-auto text-background")}
          disabled={run.isPending}
        />
      )}
      <Combobox
        value={null}
        placeholder={t("editCards.bulk.moveModule")}
        onChange={(v) => run.mutate({ action: "moveModule", ids, moduleId: v })}
        options={moduleOptions}
        className={cn(dark, "h-8 w-auto text-background")}
        disabled={run.isPending}
      />
      {active > 0 && (
        <Button
          size="sm"
          variant="outline"
          className={dark}
          disabled={run.isPending}
          onClick={() => setConfirmReset(true)}
        >
          {t("editCards.bulk.reset")}
        </Button>
      )}
      <Button size="sm" variant="destructive" disabled={run.isPending} onClick={onDelete}>
        {t("editCards.bulk.delete", { count: selected.length })}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto text-background hover:bg-background/10 hover:text-background"
        onClick={onClear}
      >
        {t("editCards.bulk.clear")}
      </Button>
      {run.isError && <span className="w-full text-destructive-foreground">{run.error.message}</span>}
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title={t("editCards.bulk.resetTitle", { count: active })}
        body={t("editCards.bulk.resetBody")}
        action={t("editCards.bulk.reset")}
        onConfirm={() => run.mutate({ action: "resetSchedule", ids })}
      />
    </div>
  );
}
