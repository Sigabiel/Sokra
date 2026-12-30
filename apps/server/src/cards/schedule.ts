/**
 * FSRS scheduling. The review log is the source of truth (append-only, mergeable across devices);
 * a card's state is replayed from its reviews whenever it is needed, so changing the algorithm's
 * parameters later reschedules every card without touching stored data.
 */
import type { CardDto, CardPhase, CardSchedule, Rating, ReviewCard } from "@sokra/shared";
import {
  type Card,
  createEmptyCard,
  FSRS6_DEFAULT_DECAY,
  Rating as FsrsRating,
  fsrs,
  type Grade,
  State,
} from "ts-fsrs";

/** Fuzz is off so that the intervals shown on the rating buttons are the ones that apply. */
const scheduler = fsrs({ enable_fuzz: false });

const GRADE: Record<Rating, Grade> = {
  again: FsrsRating.Again,
  hard: FsrsRating.Hard,
  good: FsrsRating.Good,
  easy: FsrsRating.Easy,
};

const PHASE: Record<State, CardPhase> = {
  [State.New]: "new",
  [State.Learning]: "learning",
  [State.Review]: "review",
  [State.Relearning]: "relearning",
};

export interface ReviewRow {
  rating: Rating;
  reviewedAt: Date;
}

export interface Replayed {
  card: Card;
  lastRating: Rating | null;
  /** Reviews of cards that were already spaced out: the ones retention is measured on. */
  recalls: { at: Date; passed: boolean }[];
}

/** Replays a card's reviews in order. A new card is due from the moment it was accepted. */
export function replay(since: Date, reviews: ReviewRow[]): Replayed {
  let card = createEmptyCard(since);
  let lastRating: Rating | null = null;
  const recalls: Replayed["recalls"] = [];
  const sorted = [...reviews].sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime());
  for (const r of sorted) {
    if (card.state === State.Review) recalls.push({ at: r.reviewedAt, passed: r.rating !== "again" });
    card = scheduler.next(card, r.reviewedAt, GRADE[r.rating]).card;
    lastRating = r.rating;
  }
  return { card, lastRating, recalls };
}

export function scheduleDto(r: Replayed): CardSchedule {
  return {
    phase: PHASE[r.card.state],
    due: r.card.due.toISOString(),
    reps: r.card.reps,
    lapses: r.card.lapses,
    lastReviewedAt: r.card.last_review?.toISOString() ?? null,
    lastRating: r.lastRating,
  };
}

/** When the card would be due after each rating, if rated at `now`. */
export function preview(card: Card, now: Date): Record<Rating, string> {
  const options = scheduler.repeat(card, now);
  return {
    again: options[FsrsRating.Again].card.due.toISOString(),
    hard: options[FsrsRating.Hard].card.due.toISOString(),
    good: options[FsrsRating.Good].card.due.toISOString(),
    easy: options[FsrsRating.Easy].card.due.toISOString(),
  };
}

/** A card for the review, with what each rating does now or, if it is not due yet, once it is. */
export function reviewCardDto(dto: CardDto, card: Card, now: Date): ReviewCard {
  const at = card.due > now ? card.due : now;
  return {
    ...dto,
    next: preview(card, at),
    nextFrom: at.toISOString(),
    dueInMs: at.getTime() - now.getTime(),
  };
}

/** Share of recalls that passed; null when there were none. */
export function retention(recalls: { passed: boolean }[]): number | null {
  if (recalls.length === 0) return null;
  return recalls.filter((r) => r.passed).length / recalls.length;
}

/** End of the learner's day: cards due before it count as due today. */
export function endOfDay(now: Date): Date {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

/**
 * When the card was due over time: from each point on (creation, then every review) until the next,
 * it was due at `due`. Used to tell, for a past day, how many cards were due.
 */
export function dueTimeline(since: Date, reviews: ReviewRow[]): { from: Date; due: Date }[] {
  let card = createEmptyCard(since);
  const out = [{ from: since, due: card.due }];
  const sorted = [...reviews].sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime());
  for (const r of sorted) {
    card = scheduler.next(card, r.reviewedAt, GRADE[r.rating]).card;
    out.push({ from: r.reviewedAt, due: card.due });
  }
  return out;
}

/** Days between the last review and the next due date (0 for cards not reviewed yet). */
export function intervalDays(card: Card): number {
  return card.last_review ? card.scheduled_days : 0;
}

/** The card's stability after each review: in how many days the chance to know it falls to 90 %. */
export function stabilityLog(since: Date, reviews: ReviewRow[]): { at: Date; stability: number }[] {
  let card = createEmptyCard(since);
  return [...reviews]
    .sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime())
    .map((r) => {
      card = scheduler.next(card, r.reviewedAt, GRADE[r.rating]).card;
      return { at: r.reviewedAt, stability: card.stability };
    });
}

/** The scheduler's forgetting curve: `(1 + factor * days / stability) ** decay`. */
export const FORGETTING = {
  decay: -FSRS6_DEFAULT_DECAY,
  factor: 0.9 ** (-1 / FSRS6_DEFAULT_DECAY) - 1,
};

/** Since when the card's interval has been `days` or more without a break; null when it is shorter now. */
export function spacedSince(since: Date, reviews: ReviewRow[], days: number): Date | null {
  let card = createEmptyCard(since);
  let from: Date | null = null;
  const sorted = [...reviews].sort((a, b) => a.reviewedAt.getTime() - b.reviewedAt.getTime());
  for (const r of sorted) {
    card = scheduler.next(card, r.reviewedAt, GRADE[r.rating]).card;
    from = intervalDays(card) >= days ? (from ?? r.reviewedAt) : null;
  }
  return from;
}

/** A card that has not been learned yet, as if accepted at `at`. */
export function newCard(at: Date): Card {
  return createEmptyCard(at);
}

/**
 * Replays a card's future under the expectation that every review is rated "good" at the time the
 * card comes due (cards already due are reviewed at `now`). Returns the times of those reviews
 * before `until`, so a forecast can count the cards due per day.
 */
export function projectReviews(card: Card, now: Date, until: Date, max = 60): Date[] {
  const out: Date[] = [];
  let current = card;
  for (let i = 0; i < max; i++) {
    const at = current.due > now ? current.due : now;
    if (at >= until) break;
    out.push(at);
    current = scheduler.next(current, at, FsrsRating.Good).card;
  }
  return out;
}
