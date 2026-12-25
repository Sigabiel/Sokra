import type { ResearchRunSummary } from "@sokra/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useMatchRoute } from "@tanstack/react-router";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { useFormat } from "@/views/settings/format.ts";
import { useResearchRuns } from "./parts.tsx";

/**
 * "Ready to review": a notification in the corner for every finished research run the learner has not
 * seen yet, wherever they are in the app. It also shows after closing and reopening the app, because
 * "seen" is stored on the server. (There is no push notification helper yet; see the architecture.)
 */
export function ResearchNotifier() {
  const runs = useResearchRuns();
  const matchRoute = useMatchRoute();
  const ready = (runs.data ?? []).filter(
    (r) => r.status === "done" && !r.seen && !matchRoute({ to: "/research/$runId", params: { runId: r.id } }),
  );
  if (ready.length === 0) return null;
  return (
    <div className="pointer-events-none fixed right-8 bottom-7 z-50 flex w-[380px] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {ready.slice(0, 3).map((run) => (
        <ReadyToast key={run.id} run={run} />
      ))}
    </div>
  );
}

function ReadyToast({ run }: { run: ResearchRunSummary }) {
  const t = useT();
  const format = useFormat();
  const queryClient = useQueryClient();
  const dismiss = () =>
    api
      .researchSeen(run.id)
      .then(() => queryClient.invalidateQueries({ queryKey: ["research"], exact: true }))
      .catch(() => {});
  return (
    <div
      role="status"
      className="pointer-events-auto flex animate-rise gap-3 rounded-lg border bg-card px-4 py-3.5 shadow-card"
      data-testid="research-ready"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-rate-good/10 text-rate-good">
        <Check className="size-4.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <Link
          to="/research/$runId"
          params={{ runId: run.id }}
          className="font-semibold hover:underline"
          onClick={() => void dismiss()}
        >
          {t("research.ready.title", { topic: run.topic })}
        </Link>
        <span className="type-small text-muted-foreground">
          {t("research.ready.short", {
            chapters: run.chapters,
            concepts: run.concepts,
            sources: run.sourcesKept,
            cost: format.usd(run.costUsd),
          })}
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="-mt-1 -mr-2 size-7"
        aria-label={t("research.ready.dismiss")}
        onClick={() => void dismiss()}
      >
        <X />
      </Button>
    </div>
  );
}
