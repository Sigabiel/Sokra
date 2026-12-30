import { RATINGS, type Rating, type ReviewCard } from "@sokra/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { Check, MessageSquareText, RotateCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useIntl } from "react-intl";
import { BackButton } from "@/components/BackButton.tsx";
import { Markdown } from "@/components/Markdown.tsx";
import { Placeholder } from "@/components/Page.tsx";
import { type GoalMoment, GoalReached, MilestoneDialog } from "@/components/streak/Celebrations.tsx";
import { Button } from "@/components/ui/button.tsx";
import { markSeen, STREAK_KEY, seen, useStreak, useStreakSettings } from "@/hooks/useStreak.ts";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { api } from "@/lib/api.ts";
import { staggerIndex } from "@/lib/motion.ts";
import { burst, celebrationsOn } from "@/lib/particles.ts";
import { cn } from "@/lib/utils.ts";
import { advance, nextDueAt, type ReviewRun, startRun } from "./reviewRun.ts";
import { ConceptChip, formatInterval, RATING_STYLE } from "./shared.tsx";

/** Classic review without AI: show the front, reveal the back, rate with FSRS. */
export function ReviewView() {
  const t = useT();
  const { moduleId } = useSearch({ from: "/flashcards/review" });
  const queryClient = useQueryClient();
  const [run, setRun] = useState<ReviewRun | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [done, setDone] = useState(0);
  const shownAt = useRef(Date.now());
  const startedAt = useRef(Date.now());
  const animate = celebrationsOn(useStreakSettings().animations);
  const streak = useStreak();
  const lastStreak = useRef(streak.data);
  if (!lastStreak.current && streak.data) lastStreak.current = streak.data;
  const [moment, setMoment] = useState<GoalMoment | null>(null);
  const [milestoneOpen, setMilestoneOpen] = useState(false);
  const queue = useQuery({
    queryKey: ["cards", "queue", moduleId ?? null],
    queryFn: () => api.reviewQueue(moduleId),
    staleTime: Number.POSITIVE_INFINITY,
    // Reopening the review takes a new queue, not the one from before the last ratings.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });

  // The queue is fetched once; from then on the run keeps the order and brings back cards that
  // come due again during the review.
  useEffect(() => {
    if (queue.data && run === null) setRun(startRun(queue.data, Date.now()));
  }, [queue.data, run]);

  const card = run?.due[0];
  const review = useMutation({
    mutationFn: (v: { card: ReviewCard; rating: Rating; durationMs: number }) =>
      api.reviewCard(v.card.id, { rating: v.rating, durationMs: v.durationMs }),
    onSuccess: (rated) => {
      setDone((d) => d + 1);
      setRevealed(false);
      setRun((r) => r && advance(r, rated, Date.now()));
      shownAt.current = Date.now();
      void queryClient.invalidateQueries({ queryKey: ["cards", "overview"] });
      // Not awaited: the next card must take keys and clicks while the streak is checked.
      void checkGoal();
    },
  });

  // Did this rating reach today's goal? Then the streak moment takes over the review for a moment.
  const checkGoal = async () => {
    const before = lastStreak.current;
    const after = await queryClient.fetchQuery({ queryKey: STREAK_KEY, queryFn: api.streak, staleTime: 0 });
    lastStreak.current = after;
    if (before?.goal.state === "open" && after.goal.state === "done") {
      const milestone = after.milestones.find((m) => m.reachedOn === after.today)?.days ?? null;
      setMoment({
        from: before.current,
        to: after.current,
        freezeEarned: after.freezes.lastEarned === after.today,
        milestone,
      });
      if (milestone && !seen(`milestone-${milestone}-${after.today}`)) {
        window.setTimeout(() => setMilestoneOpen(true), animate ? 2600 : 0);
      }
    }
  };

  const rate = useCallback(
    (rating: Rating) => {
      if (!card || !revealed || review.isPending) return;
      const button = document.querySelector(`[data-rating="${rating}"]`);
      if (animate && rating === "easy" && button)
        burst(button, [
          { type: "spark", n: 12, dist: 60, gravity: 18, palette: "easy" },
          { type: "glint", n: 3, delay: 40, spread: 200, dist: 34, palette: "easy" },
        ]);
      review.mutate({ card, rating, durationMs: Math.min(Date.now() - shownAt.current, 3_600_000) });
    },
    [card, revealed, review, animate],
  );

  // One listener for the whole review, reading the latest state from a ref: a listener that is
  // re-attached after every render can miss a key pressed right after the card appears.
  const keys = useRef({ revealed, card: moment ? undefined : card, rate });
  keys.current = { revealed, card: moment ? undefined : card, rate };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (
        e.target instanceof HTMLElement &&
        e.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])")
      )
        return;
      const now = keys.current;
      if (!now.card) return;
      // e.code first: it is the same on every keyboard layout and for the number pad.
      const onControl = e.target instanceof HTMLElement && e.target.closest("button, a, [role='button']");
      if (e.code === "Space" || e.key === " " || (e.key === "Enter" && !onControl)) {
        // Also when a button has focus: Space reveals or does nothing, it never clicks that button.
        e.preventDefault();
        if (!now.revealed) setRevealed(true);
        return;
      }
      const digit = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1] ?? (/^[1-4]$/.test(e.key) ? e.key : null);
      const rating = digit ? RATINGS[Number(digit) - 1] : undefined;
      if (rating && now.revealed) {
        e.preventDefault();
        now.rate(rating);
      }
    };
    // Capture phase: a component that stops the event on the way up cannot swallow the shortcut.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const again = async () => {
    const next = await queue.refetch();
    if (next.data) setRun(startRun(next.data, Date.now()));
    setRevealed(false);
    shownAt.current = Date.now();
  };

  const left = run?.due.length ?? 0;
  // Grows when a card comes back: each time it is shown counts.
  const total = done + left;
  const finished = run !== null && !card;
  const comesDueAt = run && finished ? nextDueAt(run) : null;
  const { refetch } = queue;
  // At the end, look again: other cards may be due by now, and once more when the next one comes due.
  useEffect(() => {
    if (!finished) return;
    void refetch();
    if (comesDueAt === null) return;
    const timer = window.setTimeout(() => void refetch(), Math.max(0, comesDueAt - Date.now()) + 500);
    return () => window.clearTimeout(timer);
  }, [finished, comesDueAt, refetch]);
  const scope = card?.moduleName ?? (moduleId ? null : t("review.allModules"));

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] md:min-h-0 md:gap-5 md:px-6 md:py-6">
      <header className="flex flex-col gap-2 max-md:flex-row max-md:items-center max-md:gap-3">
        <BackButton fallback="/flashcards" className="-ml-3 md:hidden" />
        <div className="flex items-center gap-2 max-md:order-last">
          <h1 className="type-body font-semibold max-md:sr-only">{t("review.title")}</h1>
          {scope && <span className="text-muted-foreground max-md:hidden">· {scope}</span>}
          {card && !moment && (
            <span className="text-muted-foreground max-md:hidden">
              · {t("review.progress", { current: done + 1, total })}
            </span>
          )}
          {card && !moment && (
            <span className="type-small text-muted-foreground tabular-nums md:hidden">
              {done + 1} / {total}
            </span>
          )}
          <span className="flex-1 max-md:hidden" />
          {card && !moment && <TalkAboutCard card={card} />}
          <Button asChild variant="ghost" size="sm" className="max-md:hidden">
            <Link to="/flashcards/edit" search={moduleId ? { moduleId } : {}}>
              {t("view.flashcards.edit")}
            </Link>
          </Button>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-muted max-md:flex-1" aria-hidden>
          <div
            className="relative h-full overflow-hidden rounded-full bg-primary transition-all"
            style={{ width: `${total ? (done / total) * 100 : 0}%` }}
          >
            {animate && done > 0 && (
              <span
                key={done}
                className="absolute inset-y-0 w-10 animate-sweep bg-gradient-to-r from-transparent via-white/90 to-transparent"
              />
            )}
          </div>
        </div>
      </header>

      {queue.isPending && <p className="text-muted-foreground">{t("common.loading")}</p>}
      {moment && streak.data && (
        <GoalReached
          streak={streak.data}
          moment={moment}
          reviewed={done}
          minutes={Math.max(1, Math.round((Date.now() - startedAt.current) / 60000))}
          left={left}
          animate={animate}
          onContinue={() => setMoment(null)}
        />
      )}
      {milestoneOpen && moment?.milestone && streak.data && (
        <MilestoneDialog
          days={moment.milestone}
          streak={streak.data}
          animate={animate}
          onClose={() => {
            markSeen(`milestone-${moment.milestone}-${streak.data?.today}`);
            setMilestoneOpen(false);
          }}
        />
      )}
      {finished && !moment && (
        <Finished
          reviewed={done}
          dueNow={queue.isFetching ? 0 : (queue.data?.cards.length ?? 0)}
          laterToday={queue.data?.later.length ?? 0}
          onAgain={again}
          checking={queue.isFetching}
        />
      )}
      {card && !moment && (
        <>
          <ReviewCardView key={card.id} card={card} revealed={revealed} />
          {/* On phones the reveal button and the ratings sit at the bottom, under the thumb. */}
          <div className="flex flex-col max-md:sticky max-md:bottom-0 max-md:-mx-4 max-md:mt-auto max-md:border-t max-md:bg-background max-md:px-4 max-md:pt-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {revealed ? (
              <RatingButtons card={card} onRate={rate} disabled={review.isPending} />
            ) : (
              <Button
                size="lg"
                className="self-center max-md:h-14 max-md:w-full"
                onClick={() => setRevealed(true)}
              >
                {t("review.reveal")}
              </Button>
            )}
          </div>
          <p className="text-center type-small text-muted-foreground max-md:hidden">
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
      className="flex animate-fade-up flex-col gap-4 rounded-xl border bg-card p-5 shadow-sm md:gap-5 md:p-8"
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
        <div className="text-[1.375rem] leading-snug md:text-[1.625rem]">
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
  const from = new Date(card.nextFrom);
  return (
    <fieldset className="grid grid-cols-4 gap-2" aria-label={t("review.rate")}>
      {RATINGS.map((rating, i) => (
        <button
          key={rating}
          type="button"
          data-rating={rating}
          disabled={disabled}
          onClick={() => onRate(rating)}
          className="flex min-h-14 animate-fade-up flex-col items-center justify-center gap-1 rounded-lg border bg-card px-1 py-2 transition-[color,background-color,border-color,scale] stagger hover:border-line-strong hover:bg-muted active:scale-[0.97] disabled:opacity-50"
          style={staggerIndex(i)}
        >
          <span className={cn("font-semibold", RATING_STYLE[rating])}>{t(`cards.rating.${rating}`)}</span>
          <span className="type-small text-muted-foreground">
            <span className="max-md:hidden">{i + 1} · </span>
            {formatInterval(intl, from, card.next[rating])}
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
