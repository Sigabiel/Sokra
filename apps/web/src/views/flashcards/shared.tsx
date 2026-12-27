import type { CardDto, Rating } from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { IntlShape } from "react-intl";
import { Badge } from "@/components/ui/badge.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import type { MessageKey } from "@/i18n/locales.ts";
import { ApiError, api } from "@/lib/api.ts";
import { cn } from "@/lib/utils.ts";

export const RATING_STYLE: Record<Rating, string> = {
  again: "text-rate-again",
  hard: "text-rate-hard",
  good: "text-rate-good",
  easy: "text-rate-easy",
};

/** "< 1 min", "10 min", "3 days", "2 months": how long until `due`, localized. */
export function formatInterval(intl: IntlShape, from: Date, due: string): string {
  const minutes = Math.max(0, (new Date(due).getTime() - from.getTime()) / 60_000);
  const unit = (value: number, u: string) =>
    intl.formatNumber(Math.max(1, Math.round(value)), { style: "unit", unit: u, unitDisplay: "long" });
  if (minutes < 1) return `< ${unit(1, "minute")}`;
  if (minutes < 60) return unit(minutes, "minute");
  if (minutes < 60 * 24) return unit(minutes / 60, "hour");
  const days = minutes / (60 * 24);
  if (days < 31) return unit(days, "day");
  if (days < 365) return unit(days / 30.4, "month");
  return unit(days / 365, "year");
}

export function ConceptChip({ name }: { name: string }) {
  return (
    <Badge variant="secondary" className="bg-concept-soft font-normal text-concept">
      {name}
    </Badge>
  );
}

/** Proposal, paused, new, learning or reviewed: where a card stands, as a small label. */
export function CardStateBadge({ card }: { card: CardDto }) {
  const t = useT();
  if (card.status === "proposed")
    return (
      <Badge variant="outline" className="border-concept/40 text-concept">
        {t("cards.state.proposed")}
      </Badge>
    );
  if (card.status === "suspended")
    return (
      <Badge variant="outline" className="border-dashed text-muted-foreground" title={t("cards.pausedNote")}>
        {t("cards.state.paused")}
      </Badge>
    );
  if (card.retiredAt) return <Badge variant="outline">{t("cards.state.retired")}</Badge>;
  const phase = card.schedule.phase;
  return (
    <Badge
      variant="outline"
      className={cn(phase === "new" ? "border-primary/40 text-primary" : "text-muted-foreground")}
    >
      {t(
        phase === "new"
          ? "cards.state.new"
          : phase === "review"
            ? "cards.state.review"
            : "cards.state.learning",
      )}
    </Badge>
  );
}

/** Asks the model for cards from a session, then opens them for review. */
export function useProposeCards() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api.proposeCards(sessionId),
    onSuccess: (_result, sessionId) => {
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
      void navigate({ to: "/flashcards/edit", search: { sessionId } });
    },
  });
}

/**
 * What to show when proposing failed. Codes the server sends for known cases are translated; other
 * errors (a provider that refused, a key that is missing) carry their own message.
 */
export function proposeErrorText(error: unknown, t: (id: MessageKey) => string): string {
  if (error instanceof ApiError) {
    if (error.code === "unreadable_answer") return t("cards.error.unreadable");
    if (error.code === "not_configured") return t("cards.error.noModel");
  }
  return error instanceof Error ? error.message : String(error);
}
