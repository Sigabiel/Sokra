import type { ResearchDepth, ResearchRunSummary, SourceTrust } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

/** Runs still going: the progress view and the sidebar poll while one of them exists. */
export const isActive = (run: Pick<ResearchRunSummary, "status"> | undefined) =>
  run?.status === "queued" || run?.status === "running";

/** All research runs, polled quickly while one is going. Shared by sidebar and notification. */
export function useResearchRuns() {
  return useQuery({
    queryKey: ["research"],
    queryFn: api.researchRuns,
    refetchInterval: (q) => (q.state.data?.some(isActive) ? 2_000 : 30_000),
  });
}

/** A site as a small letter tile, colored by how far it can be trusted (stands in for a favicon). */
export function SiteTile({
  site,
  kept,
  trust,
  size = "md",
}: {
  site: string;
  kept: boolean;
  trust?: SourceTrust | null;
  size?: "sm" | "md";
}) {
  const letter =
    site
      .replace(/^(www|docs|en|developer|learn)\./, "")
      .charAt(0)
      .toUpperCase() || "?";
  return (
    <span
      title={site}
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center font-semibold text-primary-foreground",
        size === "sm" ? "size-4 rounded-[4px] text-[9px]" : "size-5 rounded-[5px] text-[11px]",
        !kept
          ? "bg-line-strong opacity-50 grayscale"
          : trust === "primary"
            ? "bg-rate-good"
            : trust === "reference"
              ? "bg-rate-easy"
              : "bg-muted-foreground",
      )}
    >
      {letter}
    </span>
  );
}

/** "Rejected" in the same shape as the trust badge. */
export function RejectedBadge() {
  const t = useT();
  return (
    <Badge variant="secondary" className="bg-rate-again/10 font-medium text-rate-again">
      {t("research.source.rejected")}
    </Badge>
  );
}

const LEVEL: Record<ResearchDepth, number> = { overview: 1, working: 2, formal: 3 };

/** Three bars, filled up to the depth. */
export function DepthScale({ depth }: { depth: ResearchDepth | null }) {
  const level = depth ? LEVEL[depth] : 0;
  return (
    <span className="flex gap-[3px]" aria-hidden>
      {[1, 2, 3].map((i) => (
        <i key={i} className={cn("h-1.5 w-3.5 rounded-[2px]", i <= level ? "bg-primary" : "bg-border")} />
      ))}
    </span>
  );
}

/** A progress ring with the percentage in the middle. */
export function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 24;
  const length = 2 * Math.PI * r;
  return (
    <svg className="size-14 shrink-0" viewBox="0 0 56 56" role="img" aria-label={label}>
      <circle cx="28" cy="28" r={r} fill="none" className="stroke-border" strokeWidth="5" />
      <circle
        cx="28"
        cy="28"
        r={r}
        fill="none"
        className="stroke-primary transition-[stroke-dashoffset] duration-700"
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - value / 100)}
        transform="rotate(-90 28 28)"
      />
      <text
        x="28"
        y={value === 100 ? 32 : 33}
        textAnchor="middle"
        className={cn("fill-foreground font-semibold", value === 100 ? "text-xs" : "text-sm")}
      >
        {value}%
      </text>
    </svg>
  );
}

/** A source as a small pill: site tile and site name. Opens the saved copy when clicked. */
export function SourceChip({
  site,
  trust,
  title,
  onOpen,
}: {
  site: string;
  trust: SourceTrust | null;
  title?: string;
  onOpen?: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={!onOpen}
      title={title ?? site}
      aria-label={t("research.review.openSource", { site, title: title ?? site })}
      className="inline-flex max-w-64 items-center gap-1.5 rounded-full border bg-card py-0.5 pr-2 pl-0.5 type-small hover:border-line-strong focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
      data-testid="source-chip"
    >
      <SiteTile site={site} kept trust={trust} size="sm" />
      <span className="truncate">{site}</span>
    </button>
  );
}
