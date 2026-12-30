/**
 * Progress statistics (docs/architecture.md, "Progress statistics"): what the learner did per day and
 * module, and where each concept stands. Pure, so the demo in the browser counts with the same code.
 */
import type {
  ConceptStanding,
  ProgressCardDay,
  ProgressConcept,
  ProgressDto,
  ProgressSession,
  Rating,
} from "@sokra/shared";
import { spacedSince } from "../cards/schedule.ts";
import { LEARNED_DAYS } from "../lectures/progress.ts";

/** A longer pause between two messages counts as this much learning time. */
export const MAX_PAUSE_MS = 5 * 60 * 1000;

export interface ProgressInput {
  today: string;
  dailyGoal: number;
  modules: { id: string; name: string }[];
  concepts: { id: string; name: string }[];
  /** Module terms with a concept. `unlockedAt` only for terms in rotation that are not reference-only. */
  terms: { id: string; moduleId: string; conceptId: string; unlockedAt: Date | null }[];
  cards: {
    moduleId: string | null;
    conceptId: string | null;
    /** In the learner's rotation (or retired after the exam): only these decide whether a concept is learned. */
    active: boolean;
    retired: boolean;
    createdAt: Date;
    resetAt: Date | null;
    reviews: { rating: Rating; reviewedAt: Date; durationMs: number | null }[];
  }[];
  sessions: {
    id: string;
    lecture: boolean;
    title: string;
    moduleId: string | null;
    createdAt: Date;
    /** Oldest first. `unlocked` are the terms whose unlock proposal in this message was accepted. */
    messages: { fromLearner: boolean; at: Date; unlocked: string[] }[];
  }[];
}

/** One concept in one module while it is counted. */
interface Entry {
  dto: ProgressConcept;
  cards: ProgressInput["cards"];
}

const earlier = (a: string | null, b: string) => (a === null || b < a ? b : a);

export function computeProgress(input: ProgressInput, dayKey: (date: Date) => string): ProgressDto {
  const names = new Map(input.concepts.map((c) => [c.id, c.name]));
  const entries: Entry[] = [];
  const indexes = new Map<string, number>();
  const indexOf = (moduleId: string | null, conceptId: string): number => {
    const key = `${moduleId}:${conceptId}`;
    let index = indexes.get(key);
    if (index === undefined) {
      index = entries.length;
      indexes.set(key, index);
      const name = names.get(conceptId) ?? "";
      entries.push({
        dto: { id: conceptId, name, moduleId, added: null, learned: null, standing: "new" },
        cards: [],
      });
    }
    return index;
  };

  // Cards: reviews per day and module, and each concept's cards for its standing.
  const cardDays = new Map<string, ProgressCardDay>();
  for (const card of input.cards) {
    const index = card.conceptId && card.reviews.length ? indexOf(card.moduleId, card.conceptId) : null;
    for (const r of card.reviews) {
      const day = dayKey(r.reviewedAt);
      const key = `${day}:${card.moduleId}`;
      let entry = cardDays.get(key);
      if (!entry) {
        entry = { day, moduleId: card.moduleId, reviews: 0, forgot: 0, ms: 0, concepts: [] };
        cardDays.set(key, entry);
      }
      entry.reviews++;
      if (r.rating === "again") entry.forgot++;
      entry.ms += r.durationMs ?? 0;
      if (index !== null && !entry.concepts.includes(index)) entry.concepts.push(index);
      const concept = index !== null ? entries[index]?.dto : undefined;
      if (concept) concept.added = earlier(concept.added, day);
    }
  }
  const terms = new Map(input.terms.map((t) => [t.id, t]));
  for (const t of input.terms) {
    if (!t.unlockedAt) continue;
    const concept = entries[indexOf(t.moduleId, t.conceptId)]?.dto;
    if (concept) concept.added = earlier(concept.added, dayKey(t.unlockedAt));
  }

  const sessions: ProgressSession[] = [];
  for (const s of input.sessions) {
    const days: ProgressSession["days"] = [];
    // A fork starts with a copy of the other session's messages, which count there.
    const messages = s.messages.filter((m) => m.at >= s.createdAt);
    const present = new Set(messages.filter((m) => m.fromLearner).map((m) => dayKey(m.at)));
    let before: number | null = null;
    for (const m of messages) {
      const day = dayKey(m.at);
      const at = m.at.getTime();
      const pause = before === null ? 0 : Math.min(MAX_PAUSE_MS, Math.max(0, at - before));
      before = at;
      // An answer that arrives after midnight still belongs to the evening before.
      let entry = present.has(day) ? days.find((d) => d.day === day) : days.at(-1);
      if (!entry) {
        if (!present.has(day)) continue;
        entry = { day, ms: 0, concepts: [] };
        days.push(entry);
      }
      entry.ms += pause;
      for (const id of m.unlocked) {
        const term = terms.get(id);
        if (!term) continue;
        const index = indexOf(term.moduleId, term.conceptId);
        if (!entry.concepts.includes(index)) entry.concepts.push(index);
      }
    }
    if (days.length)
      sessions.push({ id: s.id, lecture: s.lecture, title: s.title, moduleId: s.moduleId, days });
  }

  for (const card of input.cards)
    if (card.conceptId) {
      const index = indexes.get(`${card.moduleId}:${card.conceptId}`);
      if (index !== undefined) entries[index]?.cards.push(card);
    }
  for (const { dto, cards } of entries) {
    dto.learned = learnedOn(cards, dayKey);
    dto.standing = dto.learned ? "learned" : standing(cards, dayKey);
  }

  const days = [...cardDays.values()].sort((a, b) => a.day.localeCompare(b.day));
  const all = [...days.map((d) => d.day), ...sessions.flatMap((s) => s.days.map((d) => d.day))];
  const first = all.reduce<string | null>(earlier, null);
  const used = new Set([...entries.map((e) => e.dto), ...days, ...sessions].map((x) => x.moduleId));
  return {
    today: input.today,
    first,
    dailyGoal: input.dailyGoal,
    modules: input.modules
      .filter((m) => used.has(m.id))
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    concepts: entries.map((e) => e.dto),
    cardDays: days,
    sessions,
  };
}

/** The day the last of the concept's cards reached 21 days, if all of them are there now. */
function learnedOn(cards: ProgressInput["cards"], dayKey: (date: Date) => string): string | null {
  const active = cards.filter((c) => c.active);
  // After the exam the cards retire; what was learned until then stays learned.
  const open = active.filter((c) => !c.retired);
  const counted = open.length ? open : active;
  let last: Date | null = null;
  for (const c of counted) {
    const reviews = c.resetAt ? c.reviews.filter((r) => r.reviewedAt >= (c.resetAt as Date)) : c.reviews;
    const at = spacedSince(c.resetAt ?? c.createdAt, reviews, LEARNED_DAYS);
    if (!at) return null;
    if (!last || at > last) last = at;
  }
  return last && dayKey(last);
}

/** Repeated means reviewed on a later day than the first; the last such day decides. */
function standing(cards: ProgressInput["cards"], dayKey: (date: Date) => string): ConceptStanding {
  const forgotOn = new Map<string, boolean>();
  for (const c of cards)
    for (const r of c.reviews) {
      const day = dayKey(r.reviewedAt);
      forgotOn.set(day, (forgotOn.get(day) ?? false) || r.rating === "again");
    }
  if (forgotOn.size < 2) return "new";
  const last = [...forgotOn.keys()].sort().at(-1) as string;
  return forgotOn.get(last) ? "forgot" : "kept";
}
