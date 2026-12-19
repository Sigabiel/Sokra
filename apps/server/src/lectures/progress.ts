/**
 * Progress of a module that unlocks concepts, counted per concept (never per lecture): covered in
 * lectures (in rotation or known) and learned with cards (every card at 21 days or more, or known).
 * Also the signal for a repeat lecture: a concept whose cards keep lapsing.
 */
import type { ConceptProgress, Rating, TermState } from "@sokra/shared";
import { intervalDays } from "../cards/schedule.ts";
import type { LoadedCard } from "../cards/store.ts";

const DAY = 24 * 3600 * 1000;
/** A card counts as learned from this interval on. */
export const LEARNED_DAYS = 21;
/** A concept keeps lapsing with this many "again" ratings … */
export const LAPSE_COUNT = 3;
/** … within this many days. */
export const LAPSE_WINDOW_DAYS = 14;

export interface ConceptCards {
  /** Intervals in days of the concept's active cards in the module. */
  intervals: number[];
  /** Reviews of those cards. */
  reviews: { rating: Rating; reviewedAt: Date }[];
}

/** Learned: in rotation, with at least one card, and every card at an interval of 21 days or more. */
export function isLearned(state: TermState, cards: ConceptCards | undefined): boolean {
  if (state !== "in_rotation" || !cards || cards.intervals.length === 0) return false;
  return cards.intervals.every((d) => d >= LEARNED_DAYS);
}

/** Keeps lapsing: in rotation and 3 or more "again" ratings on its cards in the last 14 days. */
export function isLapsing(state: TermState, cards: ConceptCards | undefined, now: Date): boolean {
  if (state !== "in_rotation" || !cards) return false;
  const since = now.getTime() - LAPSE_WINDOW_DAYS * DAY;
  return (
    cards.reviews.filter((r) => r.rating === "again" && r.reviewedAt.getTime() >= since).length >= LAPSE_COUNT
  );
}

/** The terms that count: kept long term or until the exam, and known ones. Reference-only never. */
export function counts(term: { goal: string | null; state: TermState }): boolean {
  return term.state === "known" || term.goal === "long_term" || term.goal === "until_exam";
}

export function progressOf(terms: { state: TermState; learned: boolean }[]): ConceptProgress {
  return {
    total: terms.length,
    known: terms.filter((t) => t.state === "known").length,
    inRotation: terms.filter((t) => t.state === "in_rotation").length,
    learned: terms.filter((t) => t.state === "in_rotation" && t.learned).length,
  };
}

/** Cards of a module grouped by concept, for `isLearned` and `isLapsing`. */
export function cardsByConcept(cards: LoadedCard[]): Map<string, ConceptCards> {
  const out = new Map<string, ConceptCards>();
  for (const card of cards) {
    if (!card.row.conceptId || card.row.status !== "active" || card.row.retiredAt) continue;
    const entry = out.get(card.row.conceptId) ?? { intervals: [], reviews: [] };
    entry.intervals.push(intervalDays(card.replayed.card));
    entry.reviews.push(...card.row.reviews);
    out.set(card.row.conceptId, entry);
  }
  return out;
}
