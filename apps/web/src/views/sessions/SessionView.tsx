import type { ChatMessageDto, SessionDetail, SourceView, ToolActivity } from "@sokra/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Highlighter,
  LoaderCircle,
  Search,
  SendHorizontal,
  Square,
} from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/Markdown.tsx";
import { MathText } from "@/components/MathText.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";

/** The page the tutor shows, with the quoted passage highlighted where the text layer allows. */
function SourcePanel({ source, onPage }: { source: SourceView | null; onPage: (page: number) => void }) {
  const t = useT();
  const quote = source?.quote ?? null;
  const highlight = useQuery({
    queryKey: ["highlight", source?.documentId, source?.page, quote],
    queryFn: () => api.pageHighlight(source?.documentId ?? "", source?.page ?? 1, quote ?? ""),
    enabled: Boolean(source && quote),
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
          {t("session.source.title", { document: source.documentTitle, page: source.page })}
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
          href={`${api.documentFileUrl(source.documentId)}#page=${source.page}`}
          target="_blank"
          rel="noreferrer"
          className="type-small text-primary underline-offset-4 hover:underline"
        >
          {t("session.source.open")}
        </a>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="relative mx-auto w-full max-w-3xl">
          <img
            src={api.pageImageUrl(source.documentId, source.page)}
            alt={t("material.page.alt", { document: source.documentTitle, page: source.page })}
            className="w-full rounded-md border bg-white shadow-sm"
          />
          {rects.map((r) => (
            <span
              key={`${r.x}-${r.y}`}
              aria-hidden
              data-testid="highlight"
              className="pointer-events-none absolute rounded-sm bg-concept-soft/70 ring-2 ring-concept/60 mix-blend-multiply"
              style={{
                left: `${r.x * 100}%`,
                top: `${r.y * 100}%`,
                width: `${r.w * 100}%`,
                height: `${r.h * 100}%`,
              }}
            />
          ))}
        </div>
      </div>
      {quote && highlight.isSuccess && rects.length === 0 && (
        <p className="rounded-md border-l-4 border-primary bg-card px-3 py-2 type-small">
          <span className="text-muted-foreground">{t("session.source.quote")} </span>
          {quote}
        </p>
      )}
    </section>
  );
}

function ActivityLine({ activity }: { activity: ToolActivity }) {
  const t = useT();
  const [icon, text] =
    activity.tool === "search_material"
      ? [Search, t("session.activity.search", { query: activity.query, hits: activity.hits })]
      : activity.tool === "read_section"
        ? [BookOpen, t("session.activity.read", { title: activity.title, page: activity.page })]
        : activity.tool === "show_source"
          ? [
              FileSearch,
              t("session.activity.show", {
                document: activity.source.documentTitle,
                page: activity.source.page,
              }),
            ]
          : [Highlighter, t("session.activity.highlight", { quote: activity.source.quote ?? "" })];
  const Icon = icon;
  return (
    <li className="flex items-start gap-2 type-small text-muted-foreground" data-testid="activity">
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <MathText text={text} className="line-clamp-2" />
    </li>
  );
}

function Message({ message }: { message: ChatMessageDto }) {
  const t = useT();
  const mine = message.role === "user";
  return (
    <li className="flex flex-col gap-1" data-testid={mine ? "message-user" : "message-tutor"}>
      <span className={mine ? "type-label text-muted-foreground" : "type-label text-primary"}>
        {mine ? t("session.you") : t("session.tutor")}
      </span>
      {message.activity.length > 0 && (
        <ul className="flex flex-col gap-1 py-0.5">
          {message.activity.map((a, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: activity of one message never reorders
            <ActivityLine key={i} activity={a} />
          ))}
        </ul>
      )}
      {mine ? (
        <p className="whitespace-pre-wrap">{message.text}</p>
      ) : (
        message.text && <Markdown text={message.text} />
      )}
    </li>
  );
}

interface Pending {
  user: ChatMessageDto | null;
  text: string;
  activity: ToolActivity[];
}

function ChatPanel({
  session,
  onSource,
}: {
  session: SessionDetail;
  onSource: (source: SourceView) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = pending !== null;

  // Keep the newest text in view while the answer streams in.
  const scrollKey = `${session.messages.length}:${pending?.text.length ?? 0}:${pending?.activity.length ?? 0}`;
  useEffect(() => {
    if (scrollKey) end.current?.scrollIntoView({ block: "end" });
  }, [scrollKey]);

  const send = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    setError(null);
    setPending({ user: null, text: "", activity: [] });
    const controller = new AbortController();
    abort.current = controller;
    try {
      await api.sendMessage(
        session.id,
        text,
        (event) => {
          if (event.type === "user") setPending((p) => p && { ...p, user: event.message });
          else if (event.type === "text") setPending((p) => p && { ...p, text: p.text + event.text });
          else if (event.type === "activity") {
            setPending((p) => p && { ...p, activity: [...p.activity, event.activity] });
            if (event.activity.tool === "show_source" || event.activity.tool === "highlight")
              onSource(event.activity.source);
          } else if (event.type === "error") setError(event.error);
        },
        controller.signal,
      );
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof ApiError ? (e.code ?? e.message) : String(e));
    } finally {
      abort.current = null;
      await queryClient.invalidateQueries({ queryKey: ["session", session.id] });
      queryClient.invalidateQueries({ queryKey: ["sessions"] });
      setPending(null);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <aside
      className="flex min-h-0 w-[26rem] shrink-0 flex-col border-l bg-card"
      aria-label={t("session.chat")}
    >
      <header className="flex flex-col gap-3 border-b p-5">
        <h2 className="type-heading">{session.chapterLabel ?? session.title}</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {session.messages.length === 0 && !pending && (
          <p className="text-muted-foreground">{t("session.start", { topic: session.title })}</p>
        )}
        <ol className="flex flex-col gap-5">
          {session.messages.map((m) => (
            <Message key={m.id} message={m} />
          ))}
          {pending?.user && <Message message={pending.user} />}
          {pending && (
            <li className="flex flex-col gap-1" data-testid="message-pending">
              <span className="type-label text-primary">{t("session.tutor")}</span>
              {pending.activity.length > 0 && (
                <ul className="flex flex-col gap-1 py-0.5">
                  {pending.activity.map((a, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: streamed activity only grows
                    <ActivityLine key={i} activity={a} />
                  ))}
                </ul>
              )}
              {pending.text ? (
                <Markdown text={pending.text} />
              ) : (
                <LoaderCircle
                  aria-label={t("session.thinking")}
                  className="size-4 animate-spin text-primary"
                />
              )}
            </li>
          )}
        </ol>
        {error && (
          <p className="mt-4 type-small text-rate-again" role="alert">
            {t("session.error", { message: error })}
          </p>
        )}
        <div ref={end} />
      </div>
      <footer className="flex flex-col gap-2 border-t p-4">
        {!session.available && (
          <p className="type-small text-muted-foreground">
            {t("session.noModel")}{" "}
            <Link to="/settings" className="text-primary underline-offset-4 hover:underline">
              {t("extraction.toSettings")}
            </Link>
          </p>
        )}
        <div className="flex items-end gap-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKey}
            placeholder={t("session.placeholder")}
            aria-label={t("session.message")}
            disabled={!session.available}
            rows={2}
            className="max-h-48 min-h-11 min-w-0 flex-1 resize-none"
          />
          {busy ? (
            <Button
              size="icon"
              variant="outline"
              className="shrink-0"
              aria-label={t("session.stop")}
              onClick={() => abort.current?.abort()}
            >
              <Square />
            </Button>
          ) : (
            <Button
              size="icon"
              className="shrink-0"
              aria-label={t("session.send")}
              disabled={!draft.trim() || !session.available}
              onClick={() => void send()}
            >
              <SendHorizontal />
            </Button>
          )}
        </div>
      </footer>
    </aside>
  );
}

function SessionContent({ session }: { session: SessionDetail }) {
  const t = useT();
  const [source, setSource] = useState<SourceView | null>(session.source);

  return (
    <div className="flex h-svh min-h-0">
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-6">
        <header className="flex items-center gap-3">
          <SidebarTrigger className="-ml-2 md:hidden" />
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
        </header>
        <h1 className="sr-only">{session.chapterLabel ?? session.title}</h1>
        <SourcePanel
          source={source}
          onPage={(page) => source && setSource({ ...source, page, quote: null })}
        />
      </div>
      <ChatPanel session={session} onSource={setSource} />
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
  if (session.data) return <SessionContent session={session.data} />;
  return (
    <Page title={t("view.session.title")} description={t("view.session.description")}>
      {session.error instanceof ApiError && session.error.status === 404 && (
        <Placeholder>{t("session.notFound")}</Placeholder>
      )}
    </Page>
  );
}
