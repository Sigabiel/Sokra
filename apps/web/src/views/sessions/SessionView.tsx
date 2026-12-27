import type { SessionDetail, SessionVisual, SourceView } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, LoaderCircle, SquareStack } from "lucide-react";
import { useEffect, useState } from "react";
import { BackButton } from "@/components/BackButton.tsx";
import { MathText } from "@/components/MathText.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { WebPageView } from "@/components/sources.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { staggerIndex } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";
import { proposeErrorText, useProposeCards } from "../flashcards/shared.tsx";
import { LecturePlanPanel, useLecturePlan } from "../lectures/parts.tsx";
import { ChatPanel, OpenVisual } from "./ChatPanel.tsx";
import { VisualPanel } from "./VisualPanel.tsx";

type Rect = { x: number; y: number; w: number; h: number };

interface ShownPage {
  key: string;
  documentId: string;
  documentTitle: string;
  page: number;
  /** How it arrives: paging moves sideways in the direction of the step, a new place fades up. */
  enter: "next" | "previous" | "jump";
}

const ENTER = {
  next: "animate-slide-from-end",
  previous: "animate-slide-from-start",
  jump: "animate-fade-up",
} as const;
const LEAVE = {
  next: "animate-slide-to-start",
  previous: "animate-slide-to-end",
  jump: "animate-fade-out",
} as const;

/**
 * The source page, crossfaded: a new page is loaded in the background and only then replaces the
 * old one, which moves out as the new one moves in. Highlights are drawn on once the page is there.
 */
function PageFlip({ source, rects }: { source: SourceView; rects: Rect[] }) {
  const t = useT();
  const key = `${source.documentId}:${source.page}`;
  const [shown, setShown] = useState<ShownPage | null>(null);
  const [leaving, setLeaving] = useState<ShownPage | null>(null);

  useEffect(() => {
    if (shown?.key === key) return;
    let cancelled = false;
    const next: ShownPage = {
      key,
      documentId: source.documentId,
      documentTitle: source.documentTitle,
      page: source.page,
      enter:
        shown?.documentId === source.documentId && Math.abs(shown.page - source.page) === 1
          ? source.page > shown.page
            ? "next"
            : "previous"
          : "jump",
    };
    const swap = () => {
      if (cancelled) return;
      setLeaving(shown);
      setShown(next);
    };
    // Preload, so the old page stays until the new one can take its place. A failed load swaps too.
    const img = new Image();
    img.onload = swap;
    img.onerror = swap;
    img.src = api.pageImageUrl(source.documentId, source.page);
    return () => {
      cancelled = true;
    };
  }, [key, shown, source.documentId, source.documentTitle, source.page]);

  if (!shown) return <div className="mx-auto aspect-[4/3] w-full max-w-3xl rounded-md shimmer bg-card" />;
  const current = shown.key === key;
  return (
    // Pages are white paper in both themes, so the marker keeps its light color; at night the paper dims a little.
    <div data-theme="light" className="mx-auto grid w-full max-w-3xl dark:brightness-90">
      {leaving && (
        <img
          key={`leave-${leaving.key}`}
          src={api.pageImageUrl(leaving.documentId, leaving.page)}
          alt=""
          aria-hidden
          className={cn(
            "pointer-events-none w-full self-start rounded-md border bg-white shadow-sm [grid-area:1/1]",
            LEAVE[shown.enter],
          )}
          onAnimationEnd={() => setLeaving(null)}
        />
      )}
      <div key={shown.key} className={cn("relative self-start [grid-area:1/1]", ENTER[shown.enter])}>
        <img
          src={api.pageImageUrl(shown.documentId, shown.page)}
          alt={t("material.page.alt", { document: shown.documentTitle, page: shown.page })}
          className="w-full rounded-md border bg-white shadow-sm"
        />
        {current &&
          rects.map((r, i) => (
            <span
              key={`${r.x}-${r.y}`}
              aria-hidden
              data-testid="highlight"
              className="pointer-events-none absolute origin-left animate-marker rounded-sm bg-concept-soft/70 ring-2 ring-concept/60 mix-blend-multiply [animation-delay:calc(250ms+min(var(--i),8)*90ms)]"
              style={{
                ...staggerIndex(i),
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
              }}
            />
          ))}
      </div>
    </div>
  );
}

/** The page the tutor shows, with the quoted passage highlighted where the text layer allows. */
function SourcePanel({ source, onPage }: { source: SourceView | null; onPage: (page: number) => void }) {
  const t = useT();
  const quote = source?.quote ?? null;
  const web = Boolean(source?.url);
  const highlight = useQuery({
    queryKey: ["highlight", source?.documentId, source?.page, quote],
    queryFn: () => api.pageHighlight(source?.documentId ?? "", source?.page ?? 1, quote ?? ""),
    enabled: Boolean(source && quote && !web),
    staleTime: Number.POSITIVE_INFINITY,
  });
  if (!source) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-10 text-center text-muted-foreground">
        {t("session.source.empty")}
      </div>
    );
  }
  const rects = highlight.data?.rects ?? [];
  return (
    <section
      className="flex min-h-0 flex-1 flex-col gap-3 rounded-lg bg-muted/60 p-4"
      aria-label={t("session.source.label")}
      data-testid="source-panel"
    >
      <header className="flex items-center gap-2">
        <span className="type-label text-muted-foreground uppercase">
          {web
            ? t("session.source.webTitle", {
                document: source.documentTitle,
                page: source.page,
                count: source.pageCount ?? 1,
              })
            : t("session.source.title", { document: source.documentTitle, page: source.page })}
        </span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t("session.source.previous")}
          disabled={source.page <= 1}
          onClick={() => onPage(source.page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label={t("session.source.next")}
          disabled={source.pageCount !== null && source.page >= source.pageCount}
          onClick={() => onPage(source.page + 1)}
        >
          <ChevronRight />
        </Button>
        <a
          href={source.url ?? `${api.documentFileUrl(source.documentId)}#page=${source.page}`}
          target="_blank"
          rel="noreferrer"
          className="type-small text-primary underline-offset-4 hover:underline"
        >
          {web ? t("sources.openSite") : t("session.source.open")}
        </a>
      </header>
      <div className="min-h-0 flex-1 overflow-auto overflow-x-hidden">
        {web ? (
          <WebPageView
            key={`${source.documentId}:${source.page}`}
            documentId={source.documentId}
            page={source.page}
            quote={quote}
            className="mx-auto max-w-3xl"
          />
        ) : (
          <PageFlip source={source} rects={rects} />
        )}
      </div>
      {!web && quote && highlight.isSuccess && rects.length === 0 && (
        <p className="animate-fade-up rounded-md border-l-4 border-primary bg-card px-3 py-2 type-small">
          <span className="text-muted-foreground">{t("session.source.quote")} </span>
          <MathText text={quote} />
        </p>
      )}
    </section>
  );
}

/** The visuals drawn in a session so far, oldest first. */
export function sessionVisuals(session: SessionDetail): SessionVisual[] {
  return session.messages.flatMap((m) =>
    m.activity.flatMap((a) => (a.tool === "visualize" && a.visual ? [a.visual] : [])),
  );
}

/** Has a model write cards from this session; they open as proposals in the edit view. */
function CardsButton({ session, compact = false }: { session: SessionDetail; compact?: boolean }) {
  const t = useT();
  const propose = useProposeCards();
  const hasTurns = session.messages.some((m) => m.role === "assistant");
  return (
    <div className="flex shrink-0 items-center gap-2">
      {propose.isError && (
        <span role="alert" className={cn("type-small text-destructive", compact && "sr-only")}>
          {proposeErrorText(propose.error, t)}
        </span>
      )}
      <Button
        variant={compact ? "ghost" : "outline"}
        size={compact ? "icon" : "sm"}
        className={cn(compact && "size-11 rounded-full")}
        disabled={!hasTurns || propose.isPending}
        title={hasTurns ? (compact ? t("cards.propose") : undefined) : t("cards.proposeEmpty")}
        aria-label={compact ? t("cards.propose") : undefined}
        onClick={() => propose.mutate(session.id)}
      >
        {propose.isPending ? (
          <LoaderCircle aria-hidden className={cn("animate-spin", compact && "size-5")} />
        ) : (
          <SquareStack aria-hidden className={cn(compact && "size-5")} />
        )}
        {!compact && (propose.isPending ? t("cards.proposing") : t("cards.propose"))}
      </Button>
    </div>
  );
}

type Pane = "chat" | "visual" | "source" | "plan";

/**
 * A session on a phone (docs/mockups/Mobile.html): no tab bar, a switch between chat, visual and
 * source, and the message field (or the voice bar) always docked at the bottom.
 */
function MobileSession({
  session,
  pane,
  onPane,
  visualCount,
  drawing,
  content,
  chat,
  lecture,
}: {
  lecture: boolean;
  session: SessionDetail;
  pane: Pane;
  onPane: (pane: Pane) => void;
  visualCount: number;
  drawing: boolean;
  content: React.ReactNode;
  chat: React.ReactNode;
}) {
  const t = useT();
  const context = session.breadcrumb.slice(0, -1).join(" · ");
  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden pt-[env(safe-area-inset-top)]">
      <header className="flex h-14 shrink-0 items-center gap-1 px-1">
        <BackButton fallback="/sessions" />
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="truncate type-heading">{session.chapterLabel ?? session.title}</h1>
          {context && <span className="truncate type-label text-muted-foreground">{context}</span>}
        </div>
        <CardsButton session={session} compact />
      </header>
      <Tabs value={pane} onValueChange={(v) => onPane(v as Pane)} className="shrink-0 px-4 pb-2">
        <TabsList className="h-10 w-full">
          <TabsTrigger value="chat">{t("session.chat")}</TabsTrigger>
          {lecture && <TabsTrigger value="plan">{t("lecture.tab.plan")}</TabsTrigger>}
          <TabsTrigger value="visual" className="gap-1.5">
            {t("session.view.visual")}
            {drawing && <LoaderCircle aria-hidden className="size-3.5 animate-spin text-primary" />}
            {!drawing && visualCount > 0 && (
              <span className="type-small text-muted-foreground tabular-nums">{visualCount}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="source">{t("session.view.source")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {content && <div className="flex min-h-0 flex-1 animate-fade-in flex-col px-4 pb-3">{content}</div>}
      {chat}
    </div>
  );
}

function SessionContent({ session }: { session: SessionDetail }) {
  const t = useT();
  const lecture = session.kind === "lecture";
  const plan = useLecturePlan(session);
  const [source, setSource] = useState<SourceView | null>(session.source);
  const [view, setView] = useState<"source" | "visual" | "plan">(lecture ? "plan" : "source");
  const [live, setLive] = useState<SessionVisual[]>([]);
  const [shownId, setShownId] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<string | null>(null);
  const stored = sessionVisuals(session);
  const visuals = [...stored, ...live.filter((v) => !stored.some((s) => s.id === v.id))];
  const shown = Math.max(0, shownId ? visuals.findIndex((v) => v.id === shownId) : visuals.length - 1);
  const isMobile = useIsMobile();
  const [pane, setPane] = useState<Pane>("chat");
  const openVisual = (visual: SessionVisual) => {
    setShownId(visual.id);
    setView("visual");
    setPane("visual");
  };
  const onSource = (next: SourceView | null) => {
    setSource(next);
    if (next) setView("source");
  };
  const onVisual = (topic: string, visual: SessionVisual | null) => {
    setDrawing(visual ? null : topic);
    if (!visual) {
      setView("visual");
      setPane("visual");
      return;
    }
    setLive((l) => [...l, visual]);
    openVisual(visual);
  };

  if (isMobile)
    return (
      <MobileSession
        session={session}
        pane={pane}
        onPane={setPane}
        visualCount={visuals.length}
        drawing={Boolean(drawing)}
        lecture={lecture}
        content={
          pane === "plan" && plan.data ? (
            <LecturePlanPanel plan={plan.data} started={session.messages.length > 0} />
          ) : pane === "source" ? (
            <SourcePanel
              source={source}
              onPage={(page) => source && setSource({ ...source, page, quote: null })}
            />
          ) : pane === "visual" ? (
            <VisualPanel
              visuals={visuals}
              index={shown}
              drawing={drawing}
              onIndex={(i) => setShownId(visuals[i]?.id ?? null)}
            />
          ) : null
        }
        chat={
          <OpenVisual.Provider value={openVisual}>
            <ChatPanel
              session={session}
              source={source}
              fullWidth
              listHidden={pane !== "chat"}
              className={pane === "chat" ? "flex-1" : "h-auto flex-none"}
              onSource={onSource}
              onVisual={onVisual}
            />
          </OpenVisual.Provider>
        }
      />
    );

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-6">
        <header className="flex items-center gap-3">
          <nav
            aria-label={t("module.breadcrumb")}
            className="flex min-w-0 items-center gap-1 type-small text-muted-foreground"
          >
            {session.breadcrumb.map((part, i) => (
              <span key={part} className="flex items-center gap-1 truncate">
                {i > 0 && <ChevronRight aria-hidden className="size-3 shrink-0" />}
                {i === 0 && session.moduleId ? (
                  <Link
                    to="/modules/$moduleId"
                    params={{ moduleId: session.moduleId }}
                    className="hover:underline"
                  >
                    {part}
                  </Link>
                ) : (
                  <span className={i === session.breadcrumb.length - 1 ? "text-foreground" : undefined}>
                    {part}
                  </span>
                )}
              </span>
            ))}
          </nav>
          <span className="flex-1" />
          <ul className="flex max-w-[55%] gap-1.5 overflow-x-auto" aria-label={t("session.terms")}>
            {session.terms.map((term) => (
              <li key={term.id}>
                <Badge variant="secondary" className="shrink-0 bg-concept-soft font-normal text-concept">
                  {term.label}
                </Badge>
              </li>
            ))}
          </ul>
          <CardsButton session={session} />
        </header>
        <h1 className="sr-only">{session.chapterLabel ?? session.title}</h1>
        <Tabs
          value={view}
          onValueChange={(v) => setView(v === "visual" ? "visual" : v === "plan" ? "plan" : "source")}
          className="min-h-0 flex-1"
        >
          <TabsList>
            {lecture && <TabsTrigger value="plan">{t("lecture.tab.plan")}</TabsTrigger>}
            <TabsTrigger value="source">{t("session.view.source")}</TabsTrigger>
            <TabsTrigger value="visual" className="gap-1.5">
              {t("session.view.visual")}
              {drawing && <LoaderCircle aria-hidden className="size-3.5 animate-spin text-primary" />}
              {!drawing && visuals.length > 0 && (
                <span
                  key={visuals.length}
                  className="inline-block animate-pop type-small text-muted-foreground tabular-nums"
                >
                  {visuals.length}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
          {lecture && (
            <TabsContent value="plan" className="flex min-h-0 animate-fade-in flex-col">
              {plan.data && <LecturePlanPanel plan={plan.data} started={session.messages.length > 0} />}
            </TabsContent>
          )}
          <TabsContent value="source" className="flex min-h-0 animate-fade-in flex-col">
            <SourcePanel
              source={source}
              onPage={(page) => source && setSource({ ...source, page, quote: null })}
            />
          </TabsContent>
          <TabsContent value="visual" className="flex min-h-0 animate-fade-in flex-col">
            <VisualPanel
              visuals={visuals}
              index={shown}
              drawing={drawing}
              onIndex={(i) => setShownId(visuals[i]?.id ?? null)}
            />
          </TabsContent>
        </Tabs>
      </div>
      <OpenVisual.Provider value={openVisual}>
        <ChatPanel session={session} source={source} onSource={onSource} onVisual={onVisual} />
      </OpenVisual.Provider>
    </div>
  );
}

export function SessionView() {
  const t = useT();
  const { sessionId } = useParams({ from: "/sessions/$sessionId" });
  const session = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => api.session(sessionId),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  if (session.data) return <SessionContent key={session.data.id} session={session.data} />;
  return (
    <Page title={t("view.session.title")} description={t("view.session.description")} back="/sessions">
      {session.error instanceof ApiError && session.error.status === 404 && (
        <Placeholder>{t("session.notFound")}</Placeholder>
      )}
    </Page>
  );
}
