/**
 * Progress statistics (docs/architecture.md, "Progress statistics"): what the learner did per day and
 * module, and where each concept stands. Pure, so the demo in the browser counts with the same code.
 */
import type {
  ConceptStanding,
  LearningGoal,
  ProgressCardDay,
  ProgressConcept,
  ProgressDto,
  ProgressSession,
  Rating,
} from "@sokra/shared";
import { FORGETTING, spacedSince, stabilityLog } from "../cards/schedule.ts";
import { LEARNED_DAYS } from "../lectures/progress.ts";

/** A longer pause between two messages counts as this much learning time. */
export const MAX_PAUSE_MS = 5 * 60 * 1000;

export interface ProgressInput {
  today: string;
  dailyGoal: number;
  modules: { id: string; name: string; exam: string | null }[];
  concepts: { id: string; name: string }[];
  /** Module terms with a concept. `goal` and `unlockedAt` only while the term is there and in rotation. */
  terms: {
    id: string;
    moduleId: string;
    conceptId: string;
    goal: LearningGoal | null;
    unlockedAt: Date | null;
  }[];
  cards: {
    moduleId: string | null;
    conceptId: string | null;
    /** In the learner's rotation (or retired after the exam): only these decide whether a concept is learned. */
    active: boolean;
    /** Its reviews happened, but the learner threw the card away. */
    deleted: boolean;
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

/** When a concept has several terms in a module, the goal that lasts longest counts. */
const GOALS: LearningGoal[] = ["long_term", "until_exam", "reference"];

const earlier = (a: string | null, b: string) => (a === null || b < a ? b : a);

export function computeProgress(input: ProgressInput, dayKey: (date: Date) => string): ProgressDto {
  const goals = new Map<string, LearningGoal>();
  for (const t of input.terms) {
    const key = `${t.moduleId}:${t.conceptId}`;
    const known = goals.get(key);
    if (t.goal && (!known || GOALS.indexOf(t.goal) < GOALS.indexOf(known))) goals.set(key, t.goal);
  }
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
        dto: {
          id: conceptId,
          name,
          moduleId,
          added: null,
          learned: null,
          standing: "new",
          goal: goals.get(key) ?? null,
          memory: [],
        },
        cards: [],
      });
    }
    return index;
  };

  // Cards: reviews per day and module, and each concept's cards for its standing.
  const cardDays = new Map<string, ProgressCardDay>();
  for (const card of input.cards) {
    const index = card.conceptId && card.reviews.length ? indexOf(card.moduleId, card.conceptId) : null;
    const goal = goals.get(`${card.moduleId}:${card.conceptId}`) ?? null;
    for (const r of card.reviews) {
      const day = dayKey(r.reviewedAt);
      const key = `${day}:${card.moduleId}:${goal}`;
      let entry = cardDays.get(key);
      if (!entry) {
        entry = { day, moduleId: card.moduleId, goal, reviews: 0, forgot: 0, ms: 0, concepts: [] };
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
    // Concepts kept for reference have no cards, so they are listed even when nothing dates them.
    if (!t.unlockedAt && t.goal !== "reference") continue;
    const concept = entries[indexOf(t.moduleId, t.conceptId)]?.dto;
    if (concept && t.unlockedAt) concept.added = earlier(concept.added, dayKey(t.unlockedAt));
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
    dto.memory = cards.filter((c) => !c.deleted).flatMap((c) => memoryOf(c, dayKey) ?? []);
  }

  const days = [...cardDays.values()].sort((a, b) => a.day.localeCompare(b.day));
  const all = [...days.map((d) => d.day), ...sessions.flatMap((s) => s.days.map((d) => d.day))];
  const first = all.reduce<string | null>(earlier, null);
  const met = entries.map((e) => e.dto).filter((c) => c.added);
  const used = new Set([...met, ...days, ...sessions].map((x) => x.moduleId));
  return {
    today: input.today,
    first,
    dailyGoal: input.dailyGoal,
    forgetting: FORGETTING,
    modules: input.modules
      .filter((m) => used.has(m.id))
      .map(({ id, name, exam }) => ({ id, name, exam }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    concepts: entries.map((e) => e.dto),
    cardDays: days,
    sessions,
  };
}

/** Reviews that count for the schedule: the ones since "Reset schedule". */
const scheduled = (c: ProgressInput["cards"][number]) =>
  c.resetAt ? c.reviews.filter((r) => r.reviewedAt >= (c.resetAt as Date)) : c.reviews;

/** The card's stability at the end of each day it was reviewed on; null without reviews. */
function memoryOf(
  card: ProgressInput["cards"][number],
  dayKey: (date: Date) => string,
): ProgressConcept["memory"] | null {
  const days = new Map<string, number>();
  for (const { at, stability } of stabilityLog(card.resetAt ?? card.createdAt, scheduled(card)))
    days.set(dayKey(at), Math.round(stability * 100) / 100);
  return days.size ? [[...days]] : null;
}

/** The day the last of the concept's cards reached 21 days, if all of them are there now. */
function learnedOn(cards: ProgressInput["cards"], dayKey: (date: Date) => string): string | null {
  const active = cards.filter((c) => c.active);
  // After the exam the cards retire; what was learned until then stays learned.
  const open = active.filter((c) => !c.retired);
  const counted = open.length ? open : active;
  let last: Date | null = null;
  for (const c of counted) {
    const at = spacedSince(c.resetAt ?? c.createdAt, scheduled(c), LEARNED_DAYS);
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
