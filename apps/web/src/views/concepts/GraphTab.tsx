import type { RelationType } from "@sokra/shared";
import { RELATION_TYPES } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Maximize, Minus, Play, Plus, X } from "lucide-react";
import { useMemo } from "react";
import { Combobox } from "@/components/Combobox.tsx";
import { MathText } from "@/components/MathText.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { staggerIndex, useLastPresent } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";
import { graphNodes } from "./ConceptDetail.tsx";
import { ConceptsHeader, useConceptsSearch } from "./ConceptsView.tsx";
import { ConceptGraphCanvas, EDGE_STYLE, moduleColor } from "./graph.tsx";

const ALL = "all";
const PANEL = 380;
const OVERLAY = 290;

/** The whole knowledge base as a graph; a click opens the concept in a panel that slides in from the right. */
export function GraphTab() {
  const t = useT();
  const [search, setSearch] = useConceptsSearch();
  const graph = useQuery({ queryKey: ["concepts", "graph"], queryFn: api.conceptGraph });
  const selected = search.id ?? null;
  // While the panel slides out it keeps the concept it showed.
  const shown = useLastPresent(selected);
  const byId = useMemo(() => graphNodes(graph.data), [graph.data]);
  const moduleIndex = graph.data?.modules.findIndex((m) => m.id === search.moduleId) ?? -1;
  const nodes = useMemo(
    () => [...byId.values()].filter((n) => moduleIndex < 0 || n.modules.includes(moduleIndex)),
    [byId, moduleIndex],
  );
  const edges = useMemo(() => {
    const visible = new Set(nodes.map((n) => n.id));
    return (graph.data?.edges ?? []).filter((e) => visible.has(e.from) && visible.has(e.to));
  }, [graph.data, nodes]);

  const isMobile = useIsMobile();
  return (
    <main className="relative h-app min-h-0 overflow-hidden bg-[radial-gradient(circle,var(--line)_1px,transparent_1px)] bg-[length:22px_22px]">
      {graph.data && nodes.length > 0 && (
        <ConceptGraphCanvas
          title={t("concepts.tab.graph")}
          nodes={nodes}
          edges={edges}
          selectedId={selected}
          onSelect={(id) => setSearch({ id: id ?? undefined }, true)}
          leftInset={isMobile ? 0 : OVERLAY}
          topInset={isMobile ? 170 : 0}
          minFitScale={isMobile ? 1 : 0}
          bottomInset={isMobile && selected ? window.innerHeight * 0.5 : 0}
          rightInset={selected && !isMobile ? PANEL + 16 : 0}
          controls={(zoomBy, fit) => (
            <div className={cn("absolute bottom-4 left-4 flex gap-1.5", isMobile && selected && "hidden")}>
              <Button
                variant="outline"
                size="icon"
                aria-label={t("concepts.zoomOut")}
                onClick={() => zoomBy(1 / 1.3)}
              >
                <Minus aria-hidden />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label={t("concepts.zoomIn")}
                onClick={() => zoomBy(1.3)}
              >
                <Plus aria-hidden />
              </Button>
              <Button variant="outline" onClick={fit}>
                <Maximize aria-hidden />
                {t("concepts.fit")}
              </Button>
            </div>
          )}
        />
      )}

      {/* Phones: title, tabs and search across the top; module filter and legend stay on wider screens. */}
      <div
        className="absolute top-4 left-4 flex flex-col gap-2.5 rounded-lg border bg-card p-3 shadow-sm max-md:inset-x-0 max-md:top-0 max-md:gap-0 max-md:rounded-none max-md:border-0 max-md:border-b max-md:bg-background max-md:px-4 max-md:pt-0 max-md:pb-3 max-md:shadow-none"
        style={isMobile ? undefined : { width: OVERLAY - 24 }}
      >
        <ConceptsHeader compact />
        <Combobox
          aria-label={t("concepts.findInGraph")}
          value={null}
          placeholder={t("concepts.findInGraph")}
          searchPlaceholder={t("concepts.search")}
          onChange={(id) => setSearch({ id })}
          options={nodes.map((n) => ({ value: n.id, label: n.name }))}
          className="w-full"
        />
        <Combobox
          aria-label={t("sessions.module")}
          className="w-full max-md:hidden"
          value={search.moduleId ?? ALL}
          onChange={(v) => setSearch({ moduleId: v === ALL ? undefined : v }, true)}
          options={[
            { value: ALL, label: t("editCards.allModules") },
            ...(graph.data?.modules ?? []).map((m) => ({ value: m.id, label: m.name })),
          ]}
        />
        {!isMobile && <Legend modules={graph.data?.modules ?? []} />}
        <p className="type-small text-muted-foreground max-md:hidden">
          {t("concepts.graphSummary", { concepts: nodes.length, relations: edges.length })}
        </p>
      </div>

      {graph.isSuccess && nodes.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center p-10 text-muted-foreground">
          {t("concepts.none")}
        </div>
      )}

      <aside
        aria-label={t("concepts.panel")}
        aria-hidden={!selected}
        inert={!selected}
        className={cn(
          "absolute top-4 right-4 bottom-4 flex flex-col overflow-hidden rounded-lg border bg-card shadow-xl",
          "transition-[translate,opacity] duration-(--duration-slow) ease-(--ease-panel)",
          // Phones: a sheet from the bottom over the lower part of the graph.
          "max-md:top-auto max-md:right-0 max-md:bottom-0 max-md:left-0 max-md:h-[50%] max-md:rounded-t-2xl max-md:rounded-b-none",
          !selected &&
            "pointer-events-none translate-x-[calc(100%+2rem)] opacity-0 max-md:translate-x-0 max-md:translate-y-full",
        )}
        style={isMobile ? undefined : { width: PANEL }}
        data-state={selected ? "open" : "closed"}
        data-testid="concept-aside"
      >
        {shown && <ConceptPeek id={shown} onClose={() => setSearch({ id: undefined }, true)} />}
      </aside>
    </main>
  );
}

function Legend({ modules }: { modules: { id: string; name: string }[] }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-1.5 px-1 type-small">
      <span className="type-label text-muted-foreground uppercase">{t("concepts.relations")}</span>
      {RELATION_TYPES.map((type: RelationType) => {
        const style = EDGE_STYLE[type];
        return (
          <span key={type} className="flex items-center gap-2">
            <svg width="34" height="10" aria-hidden>
              <line
                x1="0"
                y1="5"
                x2={style.arrow ? 27 : 34}
                y2="5"
                stroke={style.stroke}
                strokeWidth={style.width}
                strokeDasharray={style.dash}
              />
              {style.arrow && <path d="M26 1L34 5L26 9z" fill={style.stroke} />}
            </svg>
            {t(`concepts.relationType.${type}`)}
          </span>
        );
      })}
      {modules.length > 0 && (
        <span className="mt-1 type-label text-muted-foreground uppercase">{t("nav.modules")}</span>
      )}
      {modules.map((m, i) => (
        <span key={m.id} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: moduleColor(i) }} />
          {m.name}
        </span>
      ))}
    </div>
  );
}

/** The side panel: definition per module, a few cards, and the way into the concept and its review. */
function ConceptPeek({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  // Switching concepts keeps the old one in place until the new one is there, then fades it in.
  const concept = useQuery({
    queryKey: ["concept", id],
    queryFn: () => api.concept(id),
    placeholderData: (previous) => previous,
  });
  const cards = useQuery({
    queryKey: ["cards", "page", { conceptId: id, peek: true }],
    queryFn: () => api.cardPage({ conceptId: id, limit: 3, sort: "due" }),
    placeholderData: (previous) => previous,
  });
  const c = concept.data;
  if (!c) return <PeekSkeleton />;
  // The sections arrive one after another, top to bottom.
  const appear = (i: number, className?: string) => ({
    className: cn("animate-fade-up stagger", className),
    style: staggerIndex(i),
  });
  return (
    <div
      key={c.id}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"
      data-testid="concept-panel"
    >
      <div className="flex items-center justify-between">
        <span className="type-label text-muted-foreground uppercase">
          {t("concepts.modules", { count: c.contexts.length })}
        </span>
        <Button variant="ghost" size="icon" aria-label={t("concepts.close")} onClick={onClose}>
          <X aria-hidden />
        </Button>
      </div>
      <h2 {...appear(0, "type-title")}>{c.name}</h2>
      {c.shortDefinition && (
        <div {...appear(1)}>
          <MathText text={c.shortDefinition} className="type-reading" />
        </div>
      )}
      {c.aliases.length > 0 && (
        <div {...appear(2, "flex flex-wrap gap-1.5")}>
          {c.aliases.map((a) => (
            <Badge key={a} variant="secondary" className="font-normal">
              {a}
            </Badge>
          ))}
        </div>
      )}
      {c.contexts.length > 0 && (
        <div {...appear(3, "flex flex-col gap-3 border-t pt-3")}>
          {c.contexts.map((x) => (
            <div key={x.id} className="flex flex-col gap-1">
              <span className="flex items-center justify-between gap-2">
                <span className="type-small font-semibold">{x.moduleName}</span>
                {x.goal && <Badge variant="outline">{t(`goal.${x.goal}.label`)}</Badge>}
              </span>
              {x.definition && <MathText text={x.definition} className="type-small" />}
              {x.notation && (
                <MathText text={x.notation} className="self-start rounded-md bg-muted px-2 py-1 type-mono" />
              )}
            </div>
          ))}
        </div>
      )}
      <div {...appear(4, "flex flex-col gap-2 border-t pt-3")}>
        <span className="type-label text-muted-foreground uppercase">
          {c.retention === null
            ? t("concepts.cards", { count: c.cards })
            : t("concepts.cardsWithRetention", { count: c.cards, retention: Math.round(c.retention * 100) })}
        </span>
        {cards.data?.cards.map((card) => (
          <MathText
            key={card.id}
            text={card.front}
            className="block rounded-md border px-3 py-2 font-serif text-[15px] leading-5"
          />
        ))}
        {c.cards > 0 && (
          <Link
            to="/flashcards/edit"
            search={{ conceptId: c.id }}
            className="type-small text-primary underline"
          >
            {t("concepts.allCards", { count: c.cards })}
          </Link>
        )}
      </div>
      <div {...appear(5, "mt-auto flex gap-2 pt-2")}>
        <Button variant="outline" className="flex-1" asChild>
          <Link to="/concepts" search={{ id: c.id }}>
            {t("concepts.open")}
          </Link>
        </Button>
        {c.due > 0 && (
          <Button className="flex-1" asChild>
            <Link to="/flashcards/review">
              <Play aria-hidden />
              {t("concepts.reviewDue", { count: c.due })}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

/** Shown in the panel while a concept loads for the first time. */
function PeekSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-4 px-5 py-5" aria-hidden>
      <div className="h-4 w-24 rounded bg-muted" />
      <div className="h-7 w-3/5 rounded bg-muted" />
      <div className="flex flex-col gap-2">
        <div className="h-4 w-full rounded bg-muted" />
        <div className="h-4 w-4/5 rounded bg-muted" />
      </div>
      <div className="h-24 rounded-md shimmer bg-muted/60" />
    </div>
  );
}
