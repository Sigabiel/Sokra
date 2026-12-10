import type { SessionDetail, SourceView } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { MathText } from "@/components/MathText.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { ChatPanel } from "./ChatPanel.tsx";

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
          <MathText text={quote} />
        </p>
      )}
    </section>
  );
}

function SessionContent({ session }: { session: SessionDetail }) {
  const t = useT();
  const [source, setSource] = useState<SourceView | null>(session.source);

  return (
    <div className="flex h-svh min-h-0 overflow-hidden">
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
  if (session.data) return <SessionContent key={session.data.id} session={session.data} />;
  return (
    <Page title={t("view.session.title")} description={t("view.session.description")}>
      {session.error instanceof ApiError && session.error.status === 404 && (
        <Placeholder>{t("session.notFound")}</Placeholder>
      )}
    </Page>
  );
}
