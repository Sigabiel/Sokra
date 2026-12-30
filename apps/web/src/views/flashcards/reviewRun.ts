import type { ReviewCard, ReviewQueue } from "@sokra/shared";

/**
 * The cards of a running review. The order is not fixed at the start: a card that comes due again
 * while the learner is reviewing (a learning step, e.g. "hard" on a new card) goes to the front.
 */
export interface ReviewRun {
  /** The card on screen first, then the ones after it. */
  due: ReviewCard[];
  /** Cards that come due within the day; `at` is in this browser's time. */
  waiting: { card: ReviewCard; at: number }[];
}

const DAY = 24 * 3600 * 1000;

const wait = (card: ReviewCard, now: number) => ({ card, at: now + card.dueInMs });

export function startRun(queue: ReviewQueue, now: number): ReviewRun {
  return { due: queue.cards, waiting: queue.later.map((card) => wait(card, now)) };
}

/** After a rating: `rated` leaves the screen, and what has come due by now goes before the rest. */
export function advance(run: ReviewRun, rated: ReviewCard, now: number): ReviewRun {
  const rest = run.due.filter((c) => c.id !== rated.id);
  const waiting = run.waiting.filter((w) => w.card.id !== rated.id);
  if (rated.dueInMs < DAY) waiting.push(wait(rated, now));
  waiting.sort((a, b) => a.at - b.at);
  return {
    due: [...waiting.filter((w) => w.at <= now).map((w) => w.card), ...rest],
    waiting: waiting.filter((w) => w.at > now),
  };
}

/** When the next waiting card comes due. */
export function nextDueAt(run: ReviewRun): number | null {
  return run.waiting.length ? Math.min(...run.waiting.map((w) => w.at)) : null;
}
