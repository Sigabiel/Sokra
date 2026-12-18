import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LoaderCircle, Pencil, Play, SquareStack } from "lucide-react";
import { useIntl } from "react-intl";
import { appBarIcon } from "@/components/AppBar.tsx";
import { Page } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { ProposalList, StatTiles } from "./Overview.tsx";
import { proposeErrorText, useProposeCards } from "./shared.tsx";

/** Due cards per module, open proposals, and the way into review and editing. */
export function FlashcardsView() {
  const t = useT();
  const intl = useIntl();
  const overview = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  const data = overview.data;
  const isMobile = useIsMobile();
  return (
    <Page
      title={t("view.flashcards.title")}
      description={t("view.flashcards.description")}
      className="max-md:pb-24"
      mobileActions={
        <Button asChild variant="ghost" size="icon" className={appBarIcon}>
          <Link to="/flashcards/edit" aria-label={t("view.flashcards.edit")}>
            <Pencil aria-hidden />
          </Link>
        </Button>
      }
      actions={
        <>
          <Button asChild variant="outline">
            <Link to="/flashcards/edit">
              <Pencil aria-hidden />
              {t("view.flashcards.edit")}
            </Link>
          </Button>
          <Button asChild>
            <Link to="/flashcards/review">
              <Play aria-hidden />
              {t("overview.startReview")}
            </Link>
          </Button>
        </>
      }
    >
      {data && <StatTiles overview={data} />}
      {data && (
        <section className="flex flex-col gap-2" aria-labelledby="card-modules">
          <h2 id="card-modules" className="type-heading">
            {t("nav.modules")}
          </h2>
          {isMobile ? (
            <ul className="bleed! flex flex-col divide-y border-y">
              {data.modules.map((m) => (
                <li key={m.moduleId}>
                  <Link
                    to="/flashcards/review"
                    search={{ moduleId: m.moduleId }}
                    className="flex min-h-14 items-center gap-3 px-4 py-2.5"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium">{m.moduleName}</span>
                      <span className="truncate type-small text-muted-foreground">
                        {[
                          t("overview.cardCount", { count: m.cards }),
                          m.retention === null ? null : intl.formatNumber(m.retention, { style: "percent" }),
                          m.examDate
                            ? intl.formatDate(m.examDate, { dateStyle: "medium", timeZone: "UTC" })
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <span className="type-small font-semibold">
                      {t("overview.dueCount", { count: m.due })}
                    </span>
                    <Play aria-hidden className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("sessions.module")}</TableHead>
                    <TableHead className="text-right max-md:hidden">{t("overview.colCards")}</TableHead>
                    <TableHead className="text-right">{t("overview.colDue")}</TableHead>
                    <TableHead className="text-right max-md:hidden">{t("overview.retentionShort")}</TableHead>
                    <TableHead className="max-md:hidden">{t("overview.colExam")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.modules.map((m) => (
                    <TableRow key={m.moduleId}>
                      <TableCell className="max-w-40 truncate font-medium">{m.moduleName}</TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">{m.cards}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {m.due}
                        {m.dueNew > 0 && (
                          <span className="text-muted-foreground">
                            {" "}
                            ({t("overview.newShort", { count: m.dueNew })})
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums max-md:hidden">
                        {m.retention === null ? "–" : intl.formatNumber(m.retention, { style: "percent" })}
                      </TableCell>
                      <TableCell className="text-muted-foreground max-md:hidden">
                        {m.examDate
                          ? intl.formatDate(m.examDate, { dateStyle: "medium", timeZone: "UTC" })
                          : "–"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button asChild variant="ghost" size="sm" className="max-md:hidden">
                            <Link to="/flashcards/edit" search={{ moduleId: m.moduleId }}>
                              {t("overview.edit")}
                            </Link>
                          </Button>
                          <Button asChild variant="outline" size="sm">
                            <Link to="/flashcards/review" search={{ moduleId: m.moduleId }}>
                              {t("overview.review")}
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
      <FromSessions />
      {data && (
        <section className="flex flex-col gap-2" aria-labelledby="card-proposals">
          <h2 id="card-proposals" className="type-heading">
            {t("overview.toReview")}
          </h2>
          <ProposalList overview={data} />
        </section>
      )}
      {isMobile && (
        <div className="fixed inset-x-0 bottom-(--tabbar-h) z-10 border-t bg-background px-4 py-3">
          <Button asChild className="w-full">
            <Link to="/flashcards/review">
              <Play aria-hidden />
              {t("overview.startReview")}
            </Link>
          </Button>
        </div>
      )}
    </Page>
  );
}

/** Recent sessions with a button that has the model write cards from each. */
function FromSessions() {
  const t = useT();
  const intl = useIntl();
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api.sessions() });
  const propose = useProposeCards();
  const recent = (sessions.data ?? []).filter((s) => s.messageCount >= 2).slice(0, 8);
  return (
    <section className="flex flex-col gap-2" aria-labelledby="cards-from-sessions">
      <h2 id="cards-from-sessions" className="type-heading">
        {t("overview.fromSessions")}
      </h2>
      {sessions.isSuccess && recent.length === 0 && (
        <p className="text-muted-foreground">{t("overview.noSessions")}</p>
      )}
      {propose.isError && (
        <p role="alert" className="text-destructive">
          {proposeErrorText(propose.error, t)}
        </p>
      )}
      {recent.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border bg-card">
          {recent.map((s) => {
            const pending = propose.isPending && propose.variables === s.id;
            return (
              <li key={s.id} className="flex items-center gap-4 px-4 py-3" data-testid="cards-session-row">
                <Link
                  to="/sessions/$sessionId"
                  params={{ sessionId: s.id }}
                  className="flex min-w-0 flex-1 flex-col hover:underline"
                >
                  <span className="truncate font-medium">{s.chapterLabel ?? s.title}</span>
                  <span className="truncate type-small text-muted-foreground">
                    {[s.moduleName, intl.formatDate(s.updatedAt, { dateStyle: "medium" })]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Link>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/flashcards/edit" search={{ sessionId: s.id }}>
                    {t("overview.showCards")}
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={propose.isPending}
                  onClick={() => propose.mutate(s.id)}
                >
                  {pending ? (
                    <LoaderCircle aria-hidden className="animate-spin" />
                  ) : (
                    <SquareStack aria-hidden />
                  )}
                  {pending ? t("cards.proposing") : t("cards.propose")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
