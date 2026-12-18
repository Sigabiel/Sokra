import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ChevronLeft, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { AppBar } from "@/components/AppBar.tsx";
import { Combobox } from "@/components/Combobox.tsx";
import { Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import type { ConceptsSearch } from "@/router.tsx";
import { ConceptDetailView } from "./ConceptDetail.tsx";
import { GraphTab } from "./GraphTab.tsx";
import { ReviewTab } from "./ReviewTab.tsx";
import { SuggestConceptsButton } from "./SuggestConcepts.tsx";

const ALL = "all";

export function useConceptsSearch() {
  const search = useSearch({ from: "/concepts" });
  const navigate = useNavigate();
  const set = (patch: Partial<ConceptsSearch>, replace = false) =>
    navigate({ to: "/concepts", search: { ...search, ...patch }, replace });
  return [search, set] as const;
}

/** Graph, list and match review of the knowledge base. Each tab keeps its selection in the URL. */
export function ConceptsView() {
  const [search] = useConceptsSearch();
  const tab = search.tab ?? "list";
  const isMobile = useIsMobile();
  if (tab === "graph") return <GraphTab />;
  if (isMobile) return <MobileConcepts tab={tab} />;
  return (
    <div className="flex h-app min-h-0 overflow-hidden">
      <aside className="flex w-[300px] shrink-0 flex-col border-r bg-background">
        <div className="flex flex-col gap-3 px-3 pt-5 pb-3">
          <ConceptsHeader />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-5">
          {tab === "review" ? <ReviewTab.List /> : <ConceptList />}
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        {tab === "review" ? <ReviewTab.Detail /> : <ListDetail />}
      </main>
    </div>
  );
}

/**
 * Phones: the list (or the matches to review) fills the screen; picking one pushes its page,
 * with a back arrow to the list (docs/mockups/Mobile.html).
 */
function MobileConcepts({ tab }: { tab: "list" | "review" }) {
  const t = useT();
  const [search, setSearch] = useConceptsSearch();
  if (search.id)
    return (
      <div className="flex flex-col">
        <div className="px-1 pt-2">
          <Button
            variant="ghost"
            size="icon"
            className="size-11 rounded-full"
            aria-label={t("nav.back")}
            onClick={() => setSearch({ id: undefined })}
          >
            <ChevronLeft className="size-6" aria-hidden />
          </Button>
        </div>
        {tab === "review" ? <ReviewTab.Detail /> : <ConceptDetailView id={search.id} />}
      </div>
    );
  return (
    <div className="flex flex-col gap-3 px-4 pb-8">
      <ConceptsHeader />
      {tab === "review" ? <ReviewTab.List /> : <ConceptList />}
    </div>
  );
}

/** Title and the three tabs; shared by the side column and the graph's floating panel. */
export function ConceptsHeader({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const [search] = useConceptsSearch();
  const tab = search.tab ?? "list";
  const matches = useQuery({ queryKey: ["concepts", "matches"], queryFn: api.conceptMatches });
  const open = matches.data?.matches.length ?? 0;
  const tabs = [
    { id: "graph", label: t("concepts.tab.graph") },
    { id: "list", label: t("concepts.tab.list") },
    { id: "review", label: t("concepts.tab.review") },
  ] as const;
  const isMobile = useIsMobile();
  const nav = (
    <nav aria-label={t("concepts.tabs")} className="flex gap-1 rounded-md bg-muted p-1">
      {tabs.map((item) => (
        <Link
          key={item.id}
          to="/concepts"
          search={{ tab: item.id === "list" ? undefined : item.id }}
          aria-current={tab === item.id ? "page" : undefined}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-1 type-small font-medium text-muted-foreground max-md:py-2",
            tab === item.id && "bg-card text-foreground shadow-sm",
          )}
        >
          {item.label}
          {item.id === "review" && open > 0 && (
            <span className="rounded-full bg-concept px-1.5 text-[11px] leading-4 text-background">
              {open}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
  if (isMobile)
    return (
      <AppBar
        back="/more"
        title={t("view.concepts.title")}
        actions={<SuggestConceptsButton moduleId={search.moduleId} />}
        className={cn("pb-2", compact && "border-b")}
      >
        {nav}
      </AppBar>
    );
  return (
    <>
      <div className="flex items-center gap-2 px-1">
        <h1 className="flex-1 type-heading">{t("view.concepts.title")}</h1>
        <SuggestConceptsButton moduleId={search.moduleId} />
      </div>
      {nav}
    </>
  );
}

function ConceptList() {
  const t = useT();
  const [search, setSearch] = useConceptsSearch();
  const [text, setText] = useState(search.q ?? "");
  useEffect(() => {
    const timer = setTimeout(() => {
      if ((search.q ?? "") !== text) void setSearch({ q: text || undefined }, true);
    }, 200);
    return () => clearTimeout(timer);
  });
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const concepts = useQuery({
    queryKey: ["concepts", "list", search.q ?? "", search.moduleId ?? ""],
    queryFn: () => api.concepts({ q: search.q, moduleId: search.moduleId }),
    placeholderData: (previous) => previous,
  });
  const isMobile = useIsMobile();
  const selected = search.id ?? (isMobile ? undefined : concepts.data?.[0]?.id);

  return (
    <>
      <div className="relative flex items-center">
        <Search aria-hidden className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
        <Input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("concepts.search")}
          aria-label={t("concepts.search")}
          className="pl-8 max-md:h-11"
        />
      </div>
      {isMobile ? (
        <fieldset className="chip-row min-w-0 border-0" aria-label={t("sessions.module")}>
          {[
            { value: ALL, label: t("editCards.allModules") },
            ...(modules.data ?? []).filter((m) => !m.archivedAt).map((m) => ({ value: m.id, label: m.name })),
          ].map((o) => (
            <button
              key={o.value}
              type="button"
              className="chip"
              aria-pressed={(search.moduleId ?? ALL) === o.value}
              onClick={() => setSearch({ moduleId: o.value === ALL ? undefined : o.value }, true)}
            >
              {o.label}
            </button>
          ))}
        </fieldset>
      ) : (
        <Combobox
          aria-label={t("sessions.module")}
          value={search.moduleId ?? ALL}
          onChange={(v) => setSearch({ moduleId: v === ALL ? undefined : v }, true)}
          options={[
            { value: ALL, label: t("editCards.allModules") },
            ...(modules.data ?? []).filter((m) => !m.archivedAt).map((m) => ({ value: m.id, label: m.name })),
          ]}
          className="w-full"
        />
      )}
      <ul
        className="flex flex-col gap-0.5 max-md:-mx-4 max-md:gap-0 max-md:divide-y max-md:border-y"
        aria-label={t("concepts.listLabel")}
      >
        {concepts.data?.map((c) => (
          <li key={c.id}>
            <Link
              to="/concepts"
              search={{ ...search, id: c.id }}
              data-testid="concept-item"
              aria-current={c.id === selected ? "true" : undefined}
              className={cn(
                "flex flex-col gap-0.5 rounded-md px-2.5 py-2 hover:bg-muted max-md:min-h-14 max-md:justify-center max-md:rounded-none max-md:px-4",
                c.id === selected && "bg-accent hover:bg-accent",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate max-md:font-medium">{c.name}</span>
                <span className="type-mono text-muted-foreground max-md:type-small">{c.cards}</span>
              </span>
              <span className="truncate type-small text-muted-foreground">
                {c.modules.map((m) => m.name).join(" · ") || t("concepts.noModule")}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {concepts.isSuccess && concepts.data.length === 0 && (
        <p className="px-2 type-small text-muted-foreground">
          {search.q ? t("concepts.noMatch") : t("concepts.none")}
        </p>
      )}
    </>
  );
}

function ListDetail() {
  const t = useT();
  const [search] = useConceptsSearch();
  const concepts = useQuery({
    queryKey: ["concepts", "list", search.q ?? "", search.moduleId ?? ""],
    queryFn: () => api.concepts({ q: search.q, moduleId: search.moduleId }),
  });
  const id = search.id ?? concepts.data?.[0]?.id;
  if (!id)
    return concepts.isSuccess ? (
      <div className="p-10">
        <Placeholder>{t("concepts.emptyDetail")}</Placeholder>
      </div>
    ) : null;
  return <ConceptDetailView id={id} />;
}
