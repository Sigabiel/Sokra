import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChartColumn, ChevronRight, FileText, type LucideIcon, Network, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { Page } from "@/components/Page.tsx";
import { ServerStatus } from "@/components/ServerStatus.tsx";
import { Flame } from "@/components/streak/icons.tsx";
import { StreakPanel } from "@/components/streak/StreakWidgets.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";
import { useDocuments } from "@/views/material/documents.tsx";
import { isActive, useResearchRuns } from "@/views/research/parts.tsx";

const ENTRIES: {
  to: "/concepts" | "/material" | "/progress" | "/settings";
  label: MessageKey;
  icon: LucideIcon;
}[] = [
  { to: "/concepts", label: "nav.concepts", icon: Network },
  { to: "/material", label: "nav.material", icon: FileText },
  { to: "/progress", label: "nav.progress", icon: ChartColumn },
  { to: "/settings", label: "nav.settings", icon: Settings },
];

/** A group of rows in a rounded box, as in iOS settings. */
export function RowGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {label && <h2 className="px-1 type-label text-muted-foreground uppercase">{label}</h2>}
      <ul className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">{children}</ul>
    </section>
  );
}

const rowClass = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-muted";

/**
 * The More tab on phones: everything from the sidebar that has no tab of its own
 * (Concepts, Raw material, Progress, Settings, modules with due cards, research runs, the streak, the server status).
 */
export function MoreView() {
  const t = useT();
  const isMobile = useIsMobile();
  const modules = useQuery({ queryKey: ["modules"], queryFn: api.modules });
  const cards = useQuery({ queryKey: ["cards", "overview"], queryFn: api.cardOverview });
  const runs = useResearchRuns();
  // As in the sidebar: research still going, or done and not looked at yet, links to its progress.
  const research = (runs.data ?? []).filter((r) => isActive(r) || (r.status === "done" && !r.seen));
  const researching = new Set(research.map((r) => r.moduleId));
  const active = modules.data?.filter((m) => !m.archivedAt && !researching.has(m.id)) ?? [];
  const concepts = useQuery({ queryKey: ["concepts", "list", "", ""], queryFn: () => api.concepts({}) });
  const documents = useDocuments();
  const notes: Partial<Record<(typeof ENTRIES)[number]["to"], string>> = {
    "/concepts": concepts.data && t("more.conceptsNote", { count: concepts.data.length }),
    "/material": documents.data && t("more.materialNote", { count: documents.data.length }),
  };

  return (
    <Page title={t("view.more.title")}>
      <RowGroup>
        {ENTRIES.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <Link to={to} className={rowClass}>
              <span className="flex size-9 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="flex flex-1 flex-col">
                <span className="font-medium">{t(label)}</span>
                {notes[to] && <span className="type-small text-muted-foreground">{notes[to]}</span>}
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </RowGroup>

      {active.length + research.length > 0 && (
        <RowGroup label={t("nav.modulesGroup")}>
          {active.map((module) => {
            const due = cards.data?.modules.find((m) => m.moduleId === module.id)?.due ?? 0;
            return (
              <li key={module.id}>
                <Link to="/modules/$moduleId" params={{ moduleId: module.id }} className={rowClass}>
                  <span aria-hidden className="size-2 shrink-0 rounded-xs bg-concept" />
                  <span className="flex-1 truncate font-medium">{module.name}</span>
                  {due > 0 && <span className="type-small text-muted-foreground tabular-nums">{due}</span>}
                </Link>
              </li>
            );
          })}
          {research.map((run) => {
            const going = isActive(run);
            return (
              <li key={run.id}>
                <Link
                  to="/research/$runId"
                  params={{ runId: run.id }}
                  className={rowClass}
                  data-testid="more-research"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      going ? "animate-spin border-2 border-accent border-t-primary" : "bg-rate-good",
                    )}
                  />
                  <span className="flex-1 truncate font-medium">{run.topic}</span>
                  <span
                    className="type-small text-primary tabular-nums"
                    title={t("research.progress", { value: run.progress })}
                  >
                    {going ? `${run.progress}%` : t("research.sidebar.ready")}
                  </span>
                </Link>
              </li>
            );
          })}
        </RowGroup>
      )}

      <StreakPanel
        trigger={(streak) => (
          <button type="button" className={`${rowClass} rounded-lg border bg-card`}>
            <Flame size={22} state={streak.current ? "lit" : "ember"} />
            <span className="flex flex-1 flex-col">
              <span className="font-medium">{t("streak.count", { count: streak.current })}</span>
              <span className="type-small text-muted-foreground">
                {t("more.streakNote", { best: streak.best, freezes: streak.freezes.have })}
              </span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
          </button>
        )}
      />

      {/* On wider screens the sidebar shows the status already. */}
      {isMobile && <ServerStatus />}
    </Page>
  );
}
