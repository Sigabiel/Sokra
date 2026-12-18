import type { CardOverview, ModuleCardStats } from "@sokra/shared";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Button } from "@/components/ui/button.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";

function Tile({
  label,
  value,
  note,
  tone,
  className,
}: {
  label: string;
  value: ReactNode;
  note: string;
  tone?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1 rounded-lg border bg-card px-4 py-3 md:px-5 md:py-4", className)}>
      <span className="type-label text-muted-foreground">{label}</span>
      <span className={cn("text-[26px] leading-8 font-semibold tabular-nums md:type-display", tone)}>
        {value}
      </span>
      <span className="type-small text-muted-foreground">{note}</span>
    </div>
  );
}

/** Due today, open proposals, retention: the numbers at the top of the hub and the flashcards view. */
export function StatTiles({ overview, phoneTwo = false }: { overview: CardOverview; phoneTwo?: boolean }) {
  const t = useT();
  const intl = useIntl();
  return (
    <div className="grid grid-cols-2 gap-2 md:gap-4 lg:grid-cols-4">
      <Tile
        label={t("overview.due")}
        value={overview.due}
        note={t("overview.dueNew", { count: overview.dueNew })}
      />
      <Tile
        label={t("overview.proposals")}
        value={overview.proposals}
        note={t("overview.proposalsNote", { count: overview.proposalSessions.length })}
        tone={overview.proposals > 0 ? "text-concept" : undefined}
        className={phoneTwo ? "max-md:hidden" : undefined}
      />
      <Tile
        label={t("overview.reviewsToday")}
        value={overview.reviewsToday}
        note={t("overview.reviewsTodayNote")}
        className={phoneTwo ? "max-md:hidden" : undefined}
      />
      <Tile
        label={t("overview.retention")}
        value={
          overview.retention === null ? "–" : intl.formatNumber(overview.retention, { style: "percent" })
        }
        note={t("overview.retentionNote")}
        tone={overview.retention === null ? "text-muted-foreground" : "text-primary"}
      />
    </div>
  );
}

/** Sessions whose card proposals wait for the learner. */
export function ProposalList({ overview }: { overview: CardOverview }) {
  const t = useT();
  if (overview.proposalSessions.length === 0)
    return <p className="text-muted-foreground">{t("overview.noProposals")}</p>;
  return (
    <ul className="flex flex-col divide-y">
      {overview.proposalSessions.map((s) => (
        <li key={s.sessionId} className="flex items-center gap-3 py-3 md:gap-4">
          <span className="w-16 type-small font-semibold text-concept max-md:hidden">
            {t("overview.cardsKind")}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate">{t("overview.proposalFrom", { count: s.count, title: s.title })}</span>
            {s.moduleName && <span className="type-small text-muted-foreground">{s.moduleName}</span>}
          </span>
          <Button asChild variant="outline" size="sm">
            <Link to="/flashcards/edit" search={{ sessionId: s.sessionId }}>
              {t("overview.review")}
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** A module's cards, due count and retention as a bar. */
export function ModuleCardTile({ stats }: { stats: ModuleCardStats }) {
  const t = useT();
  const intl = useIntl();
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-4 md:p-5" data-testid="module-card-stats">
      <Link
        to="/modules/$moduleId"
        params={{ moduleId: stats.moduleId }}
        className="type-heading hover:underline"
      >
        {stats.moduleName}
      </Link>
      <div className="flex flex-col gap-1.5">
        <div className="flex justify-between type-small">
          <span>{t("overview.retentionShort")}</span>
          <span className="tabular-nums">
            {stats.retention === null ? "–" : intl.formatNumber(stats.retention, { style: "percent" })}
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${(stats.retention ?? 0) * 100}%` }}
          />
        </div>
      </div>
      <div className="flex items-center justify-between type-small">
        <span className="text-muted-foreground">{t("overview.cardCount", { count: stats.cards })}</span>
        {stats.due > 0 ? (
          <Link
            to="/flashcards/review"
            search={{ moduleId: stats.moduleId }}
            className="font-semibold hover:underline"
          >
            {t("overview.dueCount", { count: stats.due })}
          </Link>
        ) : (
          <span className="text-muted-foreground">{t("overview.dueCount", { count: 0 })}</span>
        )}
      </div>
    </div>
  );
}
