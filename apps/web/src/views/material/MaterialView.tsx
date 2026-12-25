import type { DocumentSummary, SearchHit } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Globe,
  ListFilter,
  LoaderCircle,
  Presentation,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useIntl } from "react-intl";
import { Combobox } from "@/components/Combobox.tsx";
import { Expander } from "@/components/Expander.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Pager } from "@/components/Pager.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet.tsx";
import { useKeepInPlace } from "@/hooks/use-keep-in-place.ts";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useAddMaterial } from "./AddMaterial.tsx";
import { DeleteDialog, DocumentDetails, PageDialog, sourceLabel, useDocuments } from "./documents.tsx";
import {
  DOCUMENT_SORTS,
  DOCUMENT_STATES,
  DOCUMENT_TYPES,
  type DocumentSort,
  type DocumentState,
  defaultDirection,
  FILTER_KEYS,
  filterDocuments,
  type MaterialFilters,
  PAGE_SIZE,
  pageOf,
  siteCounts,
  sortDocuments,
  stateOf,
  typeOf,
  UNRATED,
} from "./filter.ts";

const ALL = "all";
const NO_MODULE = "none";
/** The server returns at most this many passages. */
const MAX_HITS = 30;
const LONG_PRESS_MS = 450;

const HIT_START = "\u0002";
const HIT_END = "\u0003";

/** Splits a snippet at the server's hit marks into plain and marked parts. */
export function snippetParts(text: string): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  let rest = text;
  while (rest) {
    const start = rest.indexOf(HIT_START);
    if (start < 0) {
      parts.push({ text: rest, hit: false });
      break;
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), hit: false });
    const end = rest.indexOf(HIT_END, start + 1);
    const stop = end < 0 ? rest.length : end;
    parts.push({ text: rest.slice(start + 1, stop), hit: true });
    rest = rest.slice(stop + 1);
  }
  return parts;
}

function Snippet({ text }: { text: string }) {
  return (
    <span>
      {snippetParts(text).map((part, i) =>
        part.hit ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <mark key={i} className="rounded-xs bg-concept-soft px-0.5 text-foreground">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </span>
  );
}

type SetFilters = (patch: MaterialFilters) => void;

/** Raw material of all modules. The filters and the open document are part of the address. */
export function MaterialView() {
  const t = useT();
  const filters = useSearch({ from: "/material" });
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const documents = useDocuments();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const moduleId = modules.data?.some((m) => m.id === filters.moduleId) ? filters.moduleId : undefined;
  const add = useAddMaterial(moduleId);
  const setFilters: SetFilters = (patch) =>
    // On phones an open document is a page of its own, so the back gesture has to lead to the list.
    navigate({
      to: "/material",
      search: (current: MaterialFilters) => ({ ...current, ...patch }),
      replace: !(isMobile && patch.doc),
      // The table stays where it is; only the page of a document on phones starts at its top.
      resetScroll: Boolean(isMobile && patch.doc),
    });

  const open = documents.data?.find((d) => d.id === filters.doc);
  if (isMobile && filters.doc)
    return (
      <Page title={open?.title ?? t("view.material.title")} back="/material" description={open?.moduleName}>
        <DocumentDetails
          key={filters.doc}
          id={filters.doc}
          onDeleted={() => setFilters({ doc: undefined })}
        />
      </Page>
    );

  const files = documents.data?.filter((d) => typeOf(d) === "file").length ?? 0;
  return (
    <Page
      title={t("view.material.title")}
      back="/more"
      description={
        documents.data?.length
          ? t("material.summary", { files, pages: documents.data.length - files })
          : t("view.material.description")
      }
      actions={add.buttons}
      mobileActions={add.mobileButton}
    >
      <div className="flex flex-col gap-4 md:-mt-4">
        {add.panel}
        <MaterialTable documents={documents.data} filters={filters} setFilters={setFilters} />
      </div>
    </Page>
  );
}

/** The material of one module, as a tab of its page. */
export function ModuleMaterial({ moduleId }: { moduleId: string }) {
  const t = useT();
  const isMobile = useIsMobile();
  const documents = useDocuments(moduleId);
  const add = useAddMaterial(moduleId);
  const [filters, setState] = useState<MaterialFilters>({});
  const setFilters: SetFilters = (patch) => setState((current) => ({ ...current, ...patch }));

  // On phones the document takes the place of the list: it starts at its top, and going back
  // returns to where the list was.
  const detail = useRef<HTMLDivElement>(null);
  const listScroll = useRef<number | null>(null);
  const shownDoc = isMobile ? filters.doc : undefined;
  useLayoutEffect(() => {
    if (shownDoc) detail.current?.scrollIntoView({ block: "start" });
    else if (listScroll.current !== null) {
      window.scrollTo(0, listScroll.current);
      listScroll.current = null;
    }
  }, [shownDoc]);

  if (isMobile && filters.doc)
    return (
      <div ref={detail} className="flex scroll-mt-16 flex-col gap-3">
        <Button variant="ghost" className="-ml-3 self-start" onClick={() => setFilters({ doc: undefined })}>
          <ChevronLeft aria-hidden />
          {t("material.backToList")}
        </Button>
        <h2 className="type-heading">{documents.data?.find((d) => d.id === filters.doc)?.title}</h2>
        <DocumentDetails
          key={filters.doc}
          id={filters.doc}
          onDeleted={() => setFilters({ doc: undefined })}
        />
      </div>
    );
  return (
    <>
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-4">
        <p className="max-w-prose text-muted-foreground">{t("module.material.intro")}</p>
        <div className="flex shrink-0 gap-2 max-md:[&>*]:h-11 max-md:[&>*]:flex-1">{add.buttons}</div>
      </div>
      {add.panel}
      <MaterialTable
        documents={documents.data}
        filters={filters}
        setFilters={(patch) => {
          if (isMobile && patch.doc) listScroll.current = window.scrollY;
          setFilters(patch);
        }}
        inModule
      />
    </>
  );
}

/** One document per line. Narrow windows drop the columns that matter least. */
const COLUMNS =
  "md:grid-cols-[1rem_minmax(0,1fr)_10rem_7rem_1rem] xl:grid-cols-[1rem_minmax(0,1fr)_9rem_11rem_3.5rem_5rem_7.5rem_1rem]";
const COLUMNS_IN_MODULE =
  "md:grid-cols-[1rem_minmax(0,1fr)_10rem_7rem_1rem] xl:grid-cols-[1rem_minmax(0,1fr)_13rem_3.5rem_5rem_7.5rem_1rem]";
/** Columns with numbers, aligned right. */
const NUMERIC: DocumentSort[] = ["pages", "added"];
/** Columns that only wide windows show. */
const WIDE: DocumentSort[] = ["module", "pages", "added"];

/**
 * Documents as a compact table: search by name and filters on top, one line per document, a document
 * opens in place, and selected ones can be changed together. On phones a plain list.
 */
function MaterialTable({
  documents,
  filters,
  setFilters: setSearch,
  inModule = false,
}: {
  documents: DocumentSummary[] | undefined;
  filters: MaterialFilters;
  setFilters: SetFilters;
  /** Inside a module: no module column and filter. */
  inModule?: boolean;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const all = useMemo(() => documents ?? [], [documents]);

  // The field filters at once; the address follows when the learner pauses.
  const [text, setText] = useState(filters.q ?? "");
  const lastQ = useRef(filters.q ?? "");
  // Every change takes along what was just typed, so the pause never overwrites a later click.
  const update: SetFilters = (patch) => {
    const next = { q: text || undefined, ...patch };
    lastQ.current = next.q ?? "";
    setSearch(next);
  };
  // Another filter or order starts on the first page, with nothing open.
  const setFilters: SetFilters = (patch) => update({ page: undefined, doc: undefined, ...patch });
  const setFiltersRef = useRef(setFilters);
  setFiltersRef.current = setFilters;
  useEffect(() => {
    // Changed from outside: a cleared filter, or back and forward in the browser.
    if ((filters.q ?? "") === lastQ.current) return;
    lastQ.current = filters.q ?? "";
    setText(lastQ.current);
  }, [filters.q]);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (text === lastQ.current) return;
      setFiltersRef.current({});
    }, 250);
    return () => clearTimeout(timer);
  }, [text]);

  const { type, moduleId, site, state, sort, dir } = filters;
  const active: MaterialFilters = useMemo(
    () => ({ q: text.trim() || undefined, type, moduleId, site, state, sort, dir }),
    [text, type, moduleId, site, state, sort, dir],
  );
  const rows = useMemo(
    () => sortDocuments(filterDocuments(all, active), active, (d) => sourceLabel(t, d)),
    [all, active, t],
  );
  const pages = Math.ceil(rows.length / PAGE_SIZE);
  // While typing, the address still holds the page of the previous list.
  const page = text === (filters.q ?? "") ? pageOf(rows, filters) : 1;
  const first = (page - 1) * PAGE_SIZE;
  const pageRows = rows.slice(first, first + PAGE_SIZE);
  const filtered = FILTER_KEYS.some((key) => active[key] && !(inModule && key === "moduleId"));

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState(0);
  const [passages, setPassages] = useState(false);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const keepInPlace = useKeepInPlace();
  const filterKey = JSON.stringify(FILTER_KEYS.map((key) => active[key]));
  // A new filter starts a new selection; what is no longer shown should not be changed by accident.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on filter change only
  useEffect(() => {
    setSelected(new Set());
    setCursor(0);
    setPassages(false);
  }, [filterKey]);

  // "/" jumps to the search field, unless something is being typed or a dialog is open.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (target.closest("input, textarea, [contenteditable=true], [role=dialog]")) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const openId = isMobile ? undefined : filters.doc;
  const setOpen = (id: string | undefined) => {
    // A document that closes further up would pull the clicked row away.
    const row = rowRefs.current[pageRows.findIndex((d) => d.id === (id ?? openId))];
    if (row && !isMobile) keepInPlace(row);
    update({ doc: id, page: page > 1 ? page : undefined });
  };
  const setPage = (to: number) => {
    setCursor(0);
    update({ page: to > 1 ? to : undefined, doc: undefined });
    // The pager is below the list; the next page is read from its top.
    const list = listRef.current;
    if (list && list.getBoundingClientRect().top < 0) list.scrollIntoView({ block: "start" });
  };
  const chosen = rows.filter((d) => selected.has(d.id));
  const chosenHere = pageRows.filter((d) => selected.has(d.id)).length;
  const pageSelected = pageRows.length > 0 && chosenHere === pageRows.length;
  const togglePage = () =>
    setSelected((current) => {
      const next = new Set(current);
      for (const { id } of pageRows) pageSelected ? next.delete(id) : next.add(id);
      return next;
    });
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const bulk = useMutation({
    mutationFn: api.bulkDocuments,
    onSuccess: (_, { action, ids }) => {
      setSelected(new Set());
      if (action === "delete" && filters.doc && ids.includes(filters.doc)) setOpen(undefined);
      void queryClient.invalidateQueries({ queryKey: ["documents"] });
      void queryClient.invalidateQueries({ queryKey: ["document"] });
    },
  });

  function focusRow(index: number) {
    const i = Math.max(0, Math.min(pageRows.length - 1, index));
    setCursor(i);
    rowRefs.current[i]?.focus();
  }
  function onRowKey(e: KeyboardEvent, doc: DocumentSummary, index: number) {
    if (e.key === "ArrowDown") focusRow(index + 1);
    else if (e.key === "ArrowUp") focusRow(index - 1);
    else if (e.key === "Enter") setOpen(openId === doc.id ? undefined : doc.id);
    else if (e.key === " ") toggle(doc.id);
    else if (e.key === "Escape" && openId === doc.id) setOpen(undefined);
    else if (e.key === "Delete" || e.key === "Backspace")
      setConfirmIds(chosen.length > 0 ? chosen.map((d) => d.id) : [doc.id]);
    else return;
    e.preventDefault();
  }

  // Passages of the documents that pass every filter but the name.
  const query = useDeferredValue(text.trim());
  const hits = useQuery({
    queryKey: ["search", query, filters.moduleId ?? (inModule ? (all[0]?.moduleId ?? ALL) : ALL)],
    queryFn: () => api.search(query, inModule ? (all[0]?.moduleId ?? undefined) : filters.moduleId),
    enabled: query.length > 1 && all.length > 0,
  });
  const inScope = useMemo(() => new Set(filterDocuments(all, active, "q").map((d) => d.id)), [all, active]);
  const found = query.length > 1 ? (hits.data?.filter((h) => inScope.has(h.documentId)) ?? []) : [];
  const foundLabel = {
    count: found.length,
    more: String((hits.data?.length ?? 0) >= MAX_HITS),
    query,
  };

  if (!documents) return <div className="h-64 rounded-lg shimmer" />;
  if (all.length === 0) return <Placeholder>{t("material.empty")}</Placeholder>;

  const reset = () => {
    setText("");
    setFilters({
      q: undefined,
      type: undefined,
      moduleId: undefined,
      site: undefined,
      state: undefined,
    });
  };
  const columns = cn("grid items-center gap-x-3.5 px-4", inModule ? COLUMNS_IN_MODULE : COLUMNS);
  const showPassages = passages && found.length > 0;

  return (
    <>
      <Toolbar
        documents={all}
        filters={active}
        setFilters={setFilters}
        inModule={inModule}
        shown={rows.length}
        onReset={reset}
        search={
          <div className="relative flex min-w-48 flex-1 items-center">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
            />
            <Input
              ref={searchRef}
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t("material.search.placeholder")}
              aria-label={t("material.search.placeholder")}
              className="pl-8 max-md:h-11"
            />
          </div>
        }
      />

      {chosen.length > 0 && (
        <BulkBar
          count={chosen.length}
          total={rows.length}
          onSelectAll={() => setSelected(new Set(rows.map((d) => d.id)))}
          busy={bulk.isPending}
          onMove={(to) => bulk.mutate({ action: "moveModule", ids: chosen.map((d) => d.id), moduleId: to })}
          onReindex={() => bulk.mutate({ action: "reindex", ids: chosen.map((d) => d.id) })}
          onDelete={() => setConfirmIds(chosen.map((d) => d.id))}
          onClear={() => setSelected(new Set())}
        />
      )}
      {bulk.isError && (
        <p role="alert" className="type-small text-rate-again">
          {t("material.actionFailed")}
        </p>
      )}

      <section
        ref={listRef}
        aria-label={t("material.list")}
        className="scroll-mt-4 bleed! max-md:scroll-mt-16 overflow-clip rounded-lg border bg-card max-md:bg-transparent"
      >
        {!showPassages && (
          <div className={cn(columns, "sticky top-0 z-10 h-9 border-b bg-muted max-md:hidden")}>
            <Checkbox
              checked={pageSelected ? true : chosenHere > 0 ? "indeterminate" : false}
              onCheckedChange={togglePage}
              aria-label={t(pages > 1 ? "material.selectPage" : "material.selectAll", {
                count: pageRows.length,
              })}
              disabled={rows.length === 0}
            />
            {(["name", "module", "source", "pages", "added", "status"] as const).map((column) =>
              inModule && column === "module" ? null : (
                <SortHeader key={column} column={column} filters={active} setFilters={setFilters} />
              ),
            )}
          </div>
        )}
        {found.length > 0 && (
          <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-1.5 type-small">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className={cn("flex-1", !showPassages && "text-muted-foreground")}>
              {t(showPassages ? "material.passages.title" : "material.passages.also", foundLabel)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="text-primary hover:text-primary"
              onClick={() => setPassages(!showPassages)}
            >
              {t(showPassages ? "material.passages.hide" : "material.passages.show")}
            </Button>
          </div>
        )}
        {showPassages ? (
          <Passages hits={found} />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-12 text-center text-muted-foreground">
            <p>{t("material.noMatch")}</p>
            <Button variant="outline" onClick={reset}>
              {t("material.clearFilters")}
            </Button>
          </div>
        ) : (
          pageRows.map((doc, i) => (
            <div key={doc.id} className="contents">
              {isMobile ? (
                <MobileRow
                  doc={doc}
                  query={active.q}
                  showModule={!inModule}
                  selected={selected.has(doc.id)}
                  selecting={chosen.length > 0}
                  onOpen={() => setOpen(doc.id)}
                  onToggle={() => toggle(doc.id)}
                />
              ) : (
                <Row
                  doc={doc}
                  query={active.q}
                  columns={columns}
                  showModule={!inModule}
                  ref={(el) => {
                    rowRefs.current[i] = el;
                  }}
                  open={openId === doc.id}
                  selected={selected.has(doc.id)}
                  focusable={i === Math.min(cursor, pageRows.length - 1)}
                  onToggleOpen={() => {
                    setCursor(i);
                    setOpen(openId === doc.id ? undefined : doc.id);
                  }}
                  onToggleSelect={() => toggle(doc.id)}
                  onKeyDown={(e) => onRowKey(e, doc, i)}
                />
              )}
              {!isMobile && (
                <Expander open={openId === doc.id}>
                  <div className="border-b px-4 pt-4 pb-3 md:pl-12">
                    <DocumentDetails id={doc.id} onDeleted={() => setOpen(undefined)} />
                  </div>
                </Expander>
              )}
            </div>
          ))
        )}
        {!showPassages && rows.length > 0 && (
          <div className="flex min-h-11 flex-wrap items-center gap-x-3 px-4 py-1 type-small text-muted-foreground">
            <span>
              {pages > 1
                ? t("material.range", { from: first + 1, to: first + pageRows.length, count: rows.length })
                : t("material.matching", { count: rows.length, all: all.length })}
            </span>
            {filtered && (
              <Button variant="ghost" size="sm" className="text-primary hover:text-primary" onClick={reset}>
                {t("material.clearFilters")}
              </Button>
            )}
            <span className="ml-auto max-lg:hidden">{t("material.keys")}</span>
            {pages > 1 && (
              <Pager
                page={page}
                pages={pages}
                onPage={setPage}
                className="-mr-2 max-lg:ml-auto max-md:mx-auto max-md:w-full max-md:justify-between"
              />
            )}
          </div>
        )}
      </section>
      <DeleteDialog
        open={confirmIds !== null}
        count={confirmIds?.length ?? 0}
        onOpenChange={(open) => !open && setConfirmIds(null)}
        onConfirm={() => confirmIds && bulk.mutate({ action: "delete", ids: confirmIds })}
      />
    </>
  );
}

function SortHeader({
  column,
  filters,
  setFilters,
}: {
  column: DocumentSort;
  filters: MaterialFilters;
  setFilters: SetFilters;
}) {
  const t = useT();
  const active = (filters.sort ?? "added") === column;
  const dir = filters.dir ?? defaultDirection(column);
  const Arrow = dir === "asc" ? ArrowUp : ArrowDown;
  const label = t(`material.column.${column}`);
  return (
    <button
      type="button"
      onClick={() =>
        setFilters({
          sort: column === "added" ? undefined : column,
          dir: active && dir === defaultDirection(column) ? (dir === "asc" ? "desc" : "asc") : undefined,
        })
      }
      aria-label={
        active
          ? t(dir === "asc" ? "material.sortedAsc" : "material.sortedDesc", { column: label })
          : undefined
      }
      title={t("material.sortBy", { column: label })}
      className={cn(
        "flex items-center gap-1 type-label text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring",
        active && "text-foreground",
        NUMERIC.includes(column) && "justify-end",
        WIDE.includes(column) && "max-xl:hidden",
      )}
    >
      {label}
      {active && <Arrow aria-hidden className="size-3" />}
    </button>
  );
}

/** Marks the words of the search in a name. */
function Marked({ text, query }: { text: string; query?: string }) {
  const words = (query ?? "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return text;
  const pattern = new RegExp(
    `(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "gi",
  );
  return text.split(pattern).map((part, i) =>
    i % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
      <mark key={i} className="rounded-xs bg-concept-soft text-inherit">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

function DocumentIcon({ doc, className }: { doc: DocumentSummary; className?: string }) {
  const Icon = doc.kind === "web" ? Globe : doc.kind === "slides" ? Presentation : FileText;
  return <Icon aria-hidden className={cn("size-4 shrink-0 text-muted-foreground", className)} />;
}

/** Only what needs attention gets color; "Indexed" stays quiet. */
function Status({ doc }: { doc: DocumentSummary }) {
  const t = useT();
  if (doc.status === "processing")
    return (
      <span className="flex items-center gap-1.5 font-medium whitespace-nowrap text-primary">
        <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
        {t("material.status.processing", {
          percent: doc.pageCount ? Math.round((doc.progress / doc.pageCount) * 100) : 0,
        })}
      </span>
    );
  if (doc.status === "failed")
    return (
      <span className="flex items-center gap-1.5 font-medium text-rate-again">
        <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{t("material.status.failed")}</span>
      </span>
    );
  return <span className="text-muted-foreground">{t(`material.status.${doc.status}`)}</span>;
}

function useDayFormat() {
  const intl = useIntl();
  const year = new Date().getFullYear();
  return (iso: string) => {
    const date = new Date(iso);
    return intl.formatDate(
      date,
      date.getFullYear() === year
        ? { day: "numeric", month: "short" }
        : { day: "2-digit", month: "2-digit", year: "2-digit" },
    );
  };
}

function Row({
  doc,
  query,
  columns,
  showModule,
  ref,
  open,
  selected,
  focusable,
  onToggleOpen,
  onToggleSelect,
  onKeyDown,
}: {
  doc: DocumentSummary;
  query?: string;
  columns: string;
  showModule: boolean;
  ref: (el: HTMLButtonElement | null) => void;
  open: boolean;
  selected: boolean;
  focusable: boolean;
  onToggleOpen: () => void;
  onToggleSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const t = useT();
  const day = useDayFormat();
  return (
    <div
      data-testid="document-row"
      className={cn(
        columns,
        "border-b type-small hover:bg-muted/60 has-[button:focus-visible]:bg-muted",
        selected && "bg-accent/60 hover:bg-accent/70",
        open && "bg-muted",
      )}
    >
      <Checkbox
        checked={selected}
        onCheckedChange={onToggleSelect}
        aria-label={t("material.select", { document: doc.title })}
        tabIndex={-1}
      />
      <button
        ref={ref}
        type="button"
        tabIndex={focusable ? 0 : -1}
        aria-expanded={open}
        onClick={onToggleOpen}
        onKeyDown={onKeyDown}
        className="col-start-2 -col-end-1 grid min-h-10 cursor-pointer grid-cols-subgrid items-center text-left outline-none"
      >
        <span className="flex min-w-0 items-center gap-2.5" title={doc.title}>
          <DocumentIcon doc={doc} />
          <span className="truncate text-[14px] font-medium">
            <Marked text={doc.title} query={query} />
          </span>
        </span>
        {showModule && <span className="truncate max-xl:hidden">{doc.moduleName ?? "–"}</span>}
        <span className="truncate text-muted-foreground" title={doc.url ?? undefined}>
          {doc.kind === "web" ? <Marked text={doc.site ?? ""} query={query} /> : sourceLabel(t, doc)}
          {doc.trust === "unrated" && <span className="text-rate-hard"> · {t("material.unrated")}</span>}
        </span>
        <span className="text-right type-mono max-xl:hidden">{doc.pageCount ?? "–"}</span>
        <span className="text-right whitespace-nowrap text-muted-foreground tabular-nums max-xl:hidden">
          {day(doc.createdAt)}
        </span>
        <Status doc={doc} />
        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 text-muted-foreground transition-transform duration-(--duration-base)",
            open && "rotate-180",
          )}
        />
      </button>
    </div>
  );
}

/** A document on phones: name, and below it the source and module, or its status when that matters. */
function MobileRow({
  doc,
  query,
  showModule,
  selected,
  selecting,
  onOpen,
  onToggle,
}: {
  doc: DocumentSummary;
  query?: string;
  showModule: boolean;
  selected: boolean;
  /** Something is selected already: a tap selects instead of opening. */
  selecting: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const t = useT();
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false);
  const cancel = useCallback(() => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const start = (e: PointerEvent) => {
    held.current = false;
    cancel();
    const timer = setTimeout(() => {
      held.current = true;
      onToggle();
    }, LONG_PRESS_MS);
    press.current = { timer, x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent) => {
    const p = press.current;
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancel();
  };
  const second = [sourceLabel(t, doc), showModule ? doc.moduleName : null].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      data-testid="document-row"
      aria-pressed={selecting ? selected : undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        // The click that ends a long press has already selected the row.
        if (held.current) held.current = false;
        else if (selecting) onToggle();
        else onOpen();
      }}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 border-b px-4 py-2 text-left select-none [-webkit-touch-callout:none]",
        selected && "bg-accent",
      )}
    >
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-md bg-muted",
          selected && "bg-primary text-primary-foreground",
        )}
      >
        {selected ? <Check aria-hidden className="size-5" /> : <DocumentIcon doc={doc} className="size-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          <Marked text={doc.title} query={query} />
        </span>
        <span className="flex min-w-0 gap-1 type-small text-muted-foreground">
          {doc.status !== "ready" && (
            <span className="flex shrink-0 gap-1">
              <Status doc={doc} /> ·
            </span>
          )}
          <span className="truncate">{second}</span>
          {doc.trust === "unrated" && (
            <span className="shrink-0 text-rate-hard">· {t("material.unrated")}</span>
          )}
        </span>
      </span>
      {!selecting && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </button>
  );
}

function Passages({ hits }: { hits: SearchHit[] }) {
  const t = useT();
  const [open, setOpen] = useState<SearchHit | null>(null);
  return (
    <ul>
      {hits.map((hit) => (
        <li key={hit.sectionId} className="border-b last:border-b-0">
          <button
            type="button"
            onClick={() => setOpen(hit)}
            className="flex w-full flex-col gap-0.5 px-4 py-2.5 text-left hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none md:pl-12"
            data-testid="search-hit"
          >
            <span>
              <span className="font-medium">{hit.title}</span>{" "}
              <span className="type-small text-muted-foreground">
                {t("material.search.where", { document: hit.documentTitle, page: hit.pageStart })}
              </span>
            </span>
            <span className="type-small text-muted-foreground">
              <Snippet text={hit.snippet} />
            </span>
          </button>
        </li>
      ))}
      {open && (
        <PageDialog
          doc={{ id: open.documentId, title: open.documentTitle, url: open.documentUrl }}
          page={open.pageStart}
          onClose={() => setOpen(null)}
        />
      )}
    </ul>
  );
}

/** Search, type and the other filters in a row; on phones the others sit in one sheet. */
function Toolbar({
  documents,
  filters,
  setFilters,
  inModule,
  shown,
  onReset,
  search,
}: {
  documents: DocumentSummary[];
  filters: MaterialFilters;
  setFilters: SetFilters;
  inModule: boolean;
  /** Documents that pass the filters, for the sheet's button. */
  shown: number;
  onReset: () => void;
  search: ReactNode;
}) {
  const t = useT();
  const isMobile = useIsMobile();
  const [sheet, setSheet] = useState(false);
  const hint = (count: number) => t("material.count", { count });
  const setTo = (key: "moduleId" | "site") => (v: string) => setFilters({ [key]: v === ALL ? undefined : v });

  const ofType = filterDocuments(documents, filters, "type");
  const ofState = filterDocuments(documents, filters, "state");
  const ofModule = filterDocuments(documents, filters, "moduleId");
  const ofSite = filterDocuments(documents, filters, "site");
  const unrated = ofSite.filter((d) => d.trust === "unrated").length;
  const hasWeb = documents.some((d) => d.kind === "web");

  const moduleNames = new Map(
    documents.flatMap((d) => (d.moduleId ? [[d.moduleId, d.moduleName ?? ""] as const] : [])),
  );
  const moduleOptions = [
    { value: ALL, label: t("editCards.allModules") },
    ...[...moduleNames]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([value, label]) => ({
        value,
        label,
        hint: hint(ofModule.filter((d) => d.moduleId === value).length),
      })),
  ];
  const siteOptions = [
    { value: ALL, label: t("material.allSites") },
    ...(unrated > 0 || filters.site === UNRATED
      ? [{ value: UNRATED, label: t("material.unratedSites"), hint: hint(unrated) }]
      : []),
    ...siteCounts(ofSite).map(({ site, count }) => ({ value: site, label: site, hint: hint(count) })),
  ];
  // A site from the address that no longer has a match still shows as the active filter.
  if (filters.site && !siteOptions.some((o) => o.value === filters.site))
    siteOptions.push({ value: filters.site, label: filters.site, hint: hint(0) });

  const control = (active: boolean, width: string) =>
    cn(isMobile ? "h-11! w-full" : width, active && "border-primary/50 bg-accent hover:bg-accent");
  const moduleFilter = !inModule && (
    <Combobox
      aria-label={t("material.column.module")}
      value={filters.moduleId ?? ALL}
      onChange={setTo("moduleId")}
      options={moduleOptions}
      className={control(Boolean(filters.moduleId), "w-36")}
    />
  );
  const siteFilter = hasWeb && filters.type !== "file" && (
    <Combobox
      aria-label={t("material.site")}
      value={filters.site ?? ALL}
      onChange={setTo("site")}
      options={siteOptions}
      searchPlaceholder={t("material.findSite")}
      className={control(Boolean(filters.site), "w-32")}
    />
  );
  const stateFilter = (
    <Select
      value={filters.state ?? ALL}
      onValueChange={(v) => setFilters({ state: v === ALL ? undefined : (v as DocumentState) })}
    >
      <SelectTrigger
        aria-label={t("material.column.status")}
        className={control(Boolean(filters.state), "w-32")}
      >
        <SelectValue>
          {filters.state ? t(`material.state.${filters.state}`) : t("material.allStates")}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>{t("material.allStates")}</SelectItem>
        {DOCUMENT_STATES.map((state) => (
          <SelectItem key={state} value={state}>
            {t(`material.state.${state}`)}{" "}
            <span className="text-muted-foreground">
              {ofState.filter((d) => stateOf(d) === state).length}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const types = ([undefined, ...DOCUMENT_TYPES] as const).map((type) => (
    <button
      key={type ?? ALL}
      type="button"
      aria-pressed={filters.type === type}
      onClick={() => setFilters({ type, ...(type === "file" && { site: undefined }) })}
      className="max-md:chip md:rounded-[7px] md:px-3 md:py-1 md:type-small md:font-medium md:whitespace-nowrap md:text-muted-foreground md:aria-pressed:bg-card md:aria-pressed:text-foreground md:aria-pressed:shadow-sm"
    >
      {t(`material.type.${type ?? ALL}`)}{" "}
      <span className="type-mono text-xs text-muted-foreground">
        {type ? ofType.filter((d) => typeOf(d) === type).length : ofType.length}
      </span>
    </button>
  ));

  if (!isMobile)
    return (
      <div className="flex flex-wrap items-center gap-2">
        {search}
        <fieldset aria-label={t("material.column.type")} className="flex h-9 gap-0.5 rounded-md bg-muted p-1">
          {types}
        </fieldset>
        {moduleFilter}
        {siteFilter}
        {stateFilter}
      </div>
    );

  const chips = [
    {
      key: "moduleId",
      label: inModule ? undefined : filters.moduleId && moduleNames.get(filters.moduleId),
    },
    { key: "site", label: filters.site === UNRATED ? t("material.unratedSites") : filters.site },
    { key: "state", label: filters.state && t(`material.state.${filters.state}`) },
  ].filter((chip) => chip.label);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex">{search}</div>
      <div className="chip-row">
        <button type="button" className="chip" aria-pressed={chips.length > 0} onClick={() => setSheet(true)}>
          <ListFilter aria-hidden className="size-4" />
          {t("material.filter")}
        </button>
        {chips.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            className="chip"
            aria-pressed
            aria-label={t("material.removeFilter", { filter: label ?? "" })}
            onClick={() => setFilters({ [key]: undefined })}
          >
            {label}
            <X aria-hidden className="size-4" />
          </button>
        ))}
        {types}
      </div>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" showCloseButton={false} aria-describedby={undefined}>
          <SheetHeader className="pb-0">
            <SheetTitle>{t("material.filter")}</SheetTitle>
          </SheetHeader>
          <div className="flex flex-col gap-3 px-4">
            {moduleFilter && <Field label={t("material.column.module")}>{moduleFilter}</Field>}
            {siteFilter && <Field label={t("material.site")}>{siteFilter}</Field>}
            <Field label={t("material.column.status")}>{stateFilter}</Field>
            <Field label={t("material.sort")}>
              <Select
                value={filters.sort ?? "added"}
                onValueChange={(v) =>
                  setFilters({ sort: v === "added" ? undefined : (v as DocumentSort), dir: undefined })
                }
              >
                <SelectTrigger aria-label={t("material.sort")} className="h-11! w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOCUMENT_SORTS.filter((s) => !(inModule && s === "module")).map((s) => (
                    <SelectItem key={s} value={s}>
                      {t(`material.column.${s}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="flex gap-2 pt-1">
              <Button variant="ghost" className="h-11" onClick={onReset}>
                {t("material.clearFilters")}
              </Button>
              <Button className="h-11 flex-1" onClick={() => setSheet(false)}>
                {t("material.showResults", { count: shown })}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** A labelled control in the filter sheet. The control names itself for screen readers. */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span aria-hidden className="type-label text-muted-foreground">
        {label}
      </span>
      {children}
    </div>
  );
}

/** What can be done with several documents at once. */
function BulkBar({
  count,
  total,
  onSelectAll,
  busy,
  onMove,
  onReindex,
  onDelete,
  onClear,
}: {
  count: number;
  /** Documents that pass the filters, on all pages. */
  total: number;
  onSelectAll: () => void;
  busy: boolean;
  onMove: (moduleId: string | null) => void;
  onReindex: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const t = useT();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const dark =
    "border-background/25 bg-transparent text-background hover:bg-background/10 hover:text-background";
  return (
    <div
      role="toolbar"
      aria-label={t("material.bulk.label")}
      className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-background shadow-md max-md:top-16"
    >
      <span className="mr-2 font-medium">{t("material.bulk.selected", { count })}</span>
      {count < total && (
        <Button size="sm" variant="outline" className={dark} disabled={busy} onClick={onSelectAll}>
          {t("material.bulk.selectAll", { count: total })}
        </Button>
      )}
      <Combobox
        value={null}
        placeholder={t("material.bulk.move")}
        onChange={(v) => onMove(v === NO_MODULE ? null : v)}
        options={[
          ...(modules.data ?? []).filter((m) => !m.archivedAt).map((m) => ({ value: m.id, label: m.name })),
          { value: NO_MODULE, label: t("material.noModule") },
        ]}
        className={cn(dark, "h-8 w-auto text-background")}
        disabled={busy}
      />
      <Button size="sm" variant="outline" className={dark} disabled={busy} onClick={onReindex}>
        {t("material.reindex")}
      </Button>
      <Button size="sm" variant="destructive" disabled={busy} onClick={onDelete}>
        {t("material.bulk.delete", { count })}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="ml-auto text-background hover:bg-background/10 hover:text-background"
        onClick={onClear}
      >
        {t("material.bulk.clear")}
      </Button>
    </div>
  );
}
