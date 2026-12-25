import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { AppBar } from "@/components/AppBar.tsx";
import { Page, Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { ApiError, api } from "@/lib/api.ts";
import { InterviewScreen } from "./InterviewScreen.tsx";
import { ProgressActions, ProgressScreen } from "./ProgressScreen.tsx";
import { isActive } from "./parts.tsx";
import { ReviewScreen } from "./ReviewScreen.tsx";

/**
 * A research module in the making (docs/mockups/Research.html): the interview with its brief, then
 * the research run's progress. Polls the run while it is going; the run itself lives on the server.
 */
export function ResearchView() {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { runId } = useParams({ from: "/research/$runId" });
  const run = useQuery({
    queryKey: ["research", runId],
    queryFn: () => api.researchRun(runId),
    refetchInterval: (q) => (isActive(q.state.data) ? 1_500 : false),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
  const cancel = useMutation({
    mutationFn: () => api.deleteResearch(runId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["research"], exact: true });
      navigate({ to: "/modules" });
    },
  });
  const data = run.data;
  const [showResearch, setShowResearch] = useState(false);
  const isMobile = useIsMobile();

  // Seeing the finished run here counts as seeing its notification.
  const done = data?.status === "done" && !data.seen;
  useEffect(() => {
    if (!done) return;
    api
      .researchSeen(runId)
      .then(() => queryClient.invalidateQueries({ queryKey: ["research"], exact: true }))
      .catch(() => {});
  }, [done, runId, queryClient]);

  // The list (sidebar, notification) follows the run when its status changes.
  const status = data?.status;
  useEffect(() => {
    if (status) queryClient.invalidateQueries({ queryKey: ["research"], exact: true });
  }, [status, queryClient]);

  if (!data) {
    const notFound = run.error instanceof ApiError && run.error.status === 404;
    return (
      <Page title={t("research.title")} description={t("research.description")}>
        {notFound && <Placeholder>{t("research.notFound")}</Placeholder>}
      </Page>
    );
  }

  const interview = data.status === "interview";
  // A finished plan waits for review until the module is created from it.
  const review = data.status === "done" && !data.appliedAt && !showResearch;
  const title =
    interview || data.status === "done"
      ? review
        ? t("research.review")
        : data.topic
      : t("research.researching", { topic: data.topic });
  const actions = (
    <div className="flex items-center gap-2.5">
      {interview ? (
        <Button variant="ghost" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
          {t("common.cancel")}
        </Button>
      ) : review ? null : showResearch && !data.appliedAt ? (
        <Button onClick={() => setShowResearch(false)}>{t("research.review")}</Button>
      ) : (
        <ProgressActions run={data} />
      )}
    </div>
  );
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 px-4 pb-8 md:px-10 md:pt-7">
      {isMobile ? (
        <>
          <AppBar
            back="/modules"
            title={title}
            subtitle={interview ? t("module.structure.research") : review ? data.topic : undefined}
            actions={interview ? actions : undefined}
          />
          {!review && !interview && actions}
        </>
      ) : (
        <header className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <nav
              aria-label={t("module.breadcrumb")}
              className="flex items-center gap-1 type-small text-muted-foreground"
            >
              <Link to="/modules" className="hover:text-foreground">
                {t("nav.modules")}
              </Link>
              <ChevronRight className="size-3.5" />
              {interview ? (
                <>
                  <span>{t("modules.new")}</span>
                  <ChevronRight className="size-3.5" />
                  <span>{t("module.structure.research")}</span>
                </>
              ) : data.moduleId ? (
                <Link
                  to="/modules/$moduleId"
                  params={{ moduleId: data.moduleId }}
                  className="hover:text-foreground"
                >
                  {data.topic}
                </Link>
              ) : (
                <span>{data.topic}</span>
              )}
            </nav>
            <h1 className="type-title text-[28px] leading-[34px] font-semibold">{title}</h1>
          </div>
          {actions}
        </header>
      )}
      {interview ? (
        <InterviewScreen run={data} />
      ) : review ? (
        <ReviewScreen run={data} onShowResearch={() => setShowResearch(true)} />
      ) : (
        <ProgressScreen run={data} />
      )}
    </div>
  );
}
