import { RATINGS, type Rating, type ReviewCard } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Check, MessageSquareText, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { Markdown } from "@/components/Markdown.tsx";
import { Placeholder } from "@/components/Page.tsx";
import { Button } from "@/components/ui/button.tsx";
import { SidebarTrigger } from "@/components/ui/sidebar.tsx";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { staggerIndex } from "@/lib/motion.ts";
import { cn } from "@/lib/utils.ts";
import { ConceptChip, formatInterval, RATING_STYLE } from "./shared.tsx";

/** Classic review without AI: show the front, reveal the back, rate with FSRS. */
export function ReviewView() {
  const t = useT();
  const { moduleId } = useSearch({ from: "/flashcards/review" });
  const queryClient = useQueryClient();
  const [cards, setCards] = useState<ReviewCard[] | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const shownAt = useRef(Date.now());
  const queue = useQuery({
    queryKey: ["cards", "queue", moduleId ?? null],
    queryFn: () => api.reviewQueue(moduleId),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

  // The queue is taken once; learning steps that come due during the review are fetched at the end.
  useEffect(() => {
    if (queue.data && cards === null) setCards(queue.data.cards);
  }, [queue.data, cards]);

  const card = cards?.[index];
  const review = useMutation({
    mutationFn: (v: { card: ReviewCard; rating: Rating; durationMs: number }) =>
      api.reviewCard(v.card.id, { rating: v.rating, durationMs: v.durationMs }),
    onSuccess: () => {
      setDone((d) => d + 1);
      setRevealed(false);
      setIndex((i) => i + 1);
      shownAt.current = Date.now();
      void queryClient.invalidateQueries({ queryKey: ["cards", "overview"] });
    },
  });

  const rate = useCallback(
    (rating: Rating) => {
      if (!card || !revealed || review.isPending) return;
      review.mutate({ card, rating, durationMs: Math.min(Date.now() - shownAt.current, 3_600_000) });
    },
    [card, revealed, review],
  );

  // One listener for the whole review, reading the latest state from a ref: a listener that is
  // re-attached after every render can miss a key pressed right after the card appears.
  const keys = useRef({ revealed, card, rate });
  keys.current = { revealed, card, rate };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")) return;
      const now = keys.current;
      if (e.key === " " || e.key === "Enter") {
        if (!now.revealed && now.card) {
          e.preventDefault();
          setRevealed(true);
        }
        return;
      }
      const rating = RATINGS[Number(e.key) - 1];
      if (rating) now.rate(rating);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const again = async () => {
    const next = await queue.refetch();
    setCards(next.data?.cards ?? []);
    setIndex(0);
    setRevealed(false);
    shownAt.current = Date.now();
  };

  const total = cards?.length ?? 0;
  const finished = cards !== null && !card;
  const { refetch } = queue;
  // At the end, look again: cards rated "again" may be due by now, others later today.
  useEffect(() => {
    if (finished) void refetch();
  }, [finished, refetch]);
  const scope = card?.moduleName ?? (moduleId ? null : t("review.allModules"));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SidebarTrigger className="-ml-2 md:hidden" />
          <h1 className="type-body font-semibold">{t("review.title")}</h1>
          {scope && <span className="text-muted-foreground">· {scope}</span>}
          {card && (
            <span className="text-muted-foreground">
              · {t("review.progress", { current: index + 1, total })}
            </span>
          )}
          <span className="flex-1" />
          {card && <TalkAboutCard card={card} />}
          <Button asChild variant="ghost" size="sm">
            <Link to="/flashcards/edit" search={moduleId ? { moduleId } : {}}>
              {t("view.flashcards.edit")}
            </Link>
          </Button>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${total ? (index / total) * 100 : 0}%` }}
          />
        </div>
      </header>

      {queue.isPending && <p className="text-muted-foreground">{t("common.loading")}</p>}
      {finished && (
        <Finished
          reviewed={done}
          dueNow={queue.isFetching ? 0 : (queue.data?.cards.length ?? 0)}
          laterToday={queue.data?.laterToday ?? 0}
          onAgain={again}
          checking={queue.isFetching}
        />
      )}
      {card && (
        <>
          <ReviewCardView key={card.id} card={card} revealed={revealed} />
          {revealed ? (
            <RatingButtons card={card} onRate={rate} disabled={review.isPending} />
          ) : (
            <Button size="lg" className="self-center" onClick={() => setRevealed(true)}>
              {t("review.reveal")}
            </Button>
          )}
          <p className="text-center type-small text-muted-foreground">
            {revealed ? t("review.keysRate") : t("review.keysReveal")}
          </p>
          {review.isError && (
            <p role="alert" className="text-center text-destructive">
              {t("review.failed")}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ReviewCardView({ card, revealed }: { card: ReviewCard; revealed: boolean }) {
  const t = useT();
  const intl = useIntl();
  const last = card.schedule.lastReviewedAt;
  return (
    <article
      className="flex animate-fade-up flex-col gap-5 rounded-xl border bg-card p-8 shadow-sm"
      aria-live="polite"
    >
      <div className="flex items-center gap-2 type-small text-muted-foreground">
        {card.conceptName && <ConceptChip name={card.conceptName} />}
        {card.moduleName && <span>{card.moduleName}</span>}
        <span className="flex-1" />
        {last && card.schedule.lastRating ? (
          <span>
            {t("review.last", {
              when: intl.formatDate(last, { dateStyle: "medium" }),
              rating: t(`cards.rating.${card.schedule.lastRating}`),
            })}
          </span>
        ) : (
          <span>{t("cards.state.new")}</span>
        )}
      </div>
      <div className="type-reading" data-testid="card-front">
        <div className="text-[1.625rem] leading-snug">
          <Markdown text={card.front} />
        </div>
      </div>
      {revealed && (
        <>
          <hr className="origin-left animate-marker" />
          <div className="flex animate-fade-up flex-col gap-2">
            <span className="type-label text-muted-foreground">{t("cards.back")}</span>
            <div className="type-reading" data-testid="card-back">
              <div className="text-lg">
                <Markdown text={card.back} />
              </div>
            </div>
          </div>
          {(card.source || card.sessionTitle) && (
            <p className="type-small text-muted-foreground">
              {card.source && t("cards.source", { document: card.source.label, page: card.source.page })}
              {card.source && card.sessionId && " · "}
              {card.sessionId && (
                <Link to="/sessions/$sessionId" params={{ sessionId: card.sessionId }} className="underline">
                  {t("cards.fromSession", { title: card.sessionTitle ?? "" })}
                </Link>
              )}
            </p>
          )}
        </>
      )}
    </article>
  );
}

function RatingButtons({
  card,
  onRate,
  disabled,
}: {
  card: ReviewCard;
  onRate: (rating: Rating) => void;
  disabled: boolean;
}) {
  const t = useT();
  const intl = useIntl();
  const now = new Date();
  return (
    <fieldset className="grid grid-cols-4 gap-2" aria-label={t("review.rate")}>
      {RATINGS.map((rating, i) => (
        <button
          key={rating}
          type="button"
          disabled={disabled}
          onClick={() => onRate(rating)}
          className="flex animate-fade-up flex-col items-center gap-1 rounded-lg border bg-card px-3 py-3 transition-[color,background-color,border-color,scale] stagger hover:border-line-strong hover:bg-muted active:scale-[0.97] disabled:opacity-50"
          style={staggerIndex(i)}
        >
          <span className={cn("font-semibold", RATING_STYLE[rating])}>{t(`cards.rating.${rating}`)}</span>
          <span className="type-small text-muted-foreground">
            {i + 1} · {formatInterval(intl, now, card.next[rating])}
          </span>
        </button>
      ))}
    </fieldset>
  );
}

function Finished({
  reviewed,
  dueNow,
  laterToday,
  onAgain,
  checking,
}: {
  reviewed: number;
  dueNow: number;
  laterToday: number;
  onAgain: () => void;
  checking: boolean;
}) {
  const t = useT();
  return (
    <Placeholder>
      <div className="flex flex-col items-center gap-3">
        <Check aria-hidden className="size-6 animate-pop text-primary" />
        <p className="type-heading text-foreground">
          {reviewed > 0 ? t("review.doneCount", { count: reviewed }) : t("review.nothingDue")}
        </p>
        {dueNow > 0 && <p>{t("review.dueAgain", { count: dueNow })}</p>}
        {dueNow === 0 && laterToday > 0 && <p>{t("review.laterToday", { count: laterToday })}</p>}
        <div className="flex gap-2">
          {dueNow > 0 && <Button onClick={onAgain}>{t("review.continue")}</Button>}
          {dueNow === 0 && laterToday > 0 && (
            <Button variant="outline" onClick={() => onAgain()} disabled={checking}>
              <RotateCw aria-hidden />
              {t("review.checkAgain")}
            </Button>
          )}
          <Button asChild variant="ghost">
            <Link to="/">{t("review.backToHub")}</Link>
          </Button>
        </div>
      </div>
    </Placeholder>
  );
}

/**
 * Back to the session the card came from (or a new session in its module, for cards written by
 * hand), with a question about the card waiting in the chat input.
 */
function TalkAboutCard({ card }: { card: ReviewCard }) {
  const t = useT();
  const navigate = useNavigate();
  const ask = t("review.askAboutCard", { front: card.front, back: card.back });
  const start = useMutation({
    mutationFn: async () => {
      if (card.sessionId) return card.sessionId;
      const created = await api.createSession({ moduleId: card.moduleId ?? "" });
      return created.id;
    },
    onSuccess: (sessionId) =>
      navigate({ to: "/sessions/$sessionId", params: { sessionId }, search: { ask } }),
  });
  if (!card.sessionId && !card.moduleId) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={start.isPending}
      onClick={() => start.mutate()}
      title={card.sessionTitle ? t("cards.fromSession", { title: card.sessionTitle }) : undefined}
    >
      <MessageSquareText aria-hidden />
      {card.sessionId ? t("review.toSession") : t("review.talkAbout")}
    </Button>
  );
}
