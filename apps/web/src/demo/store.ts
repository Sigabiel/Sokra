import type {
  CardDto,
  CardKind,
  CardStatus,
  ChatMessageDto,
  ConceptMatchDto,
  ConceptMatchKind,
  LearningGoal,
  ModuleKind,
  Rating,
  RelationType,
  SessionKind,
  StreakDto,
  TermState,
} from "@sokra/shared";
import {
  dueTimeline,
  endOfDay,
  intervalDays,
  type Replayed,
  type ReviewRow,
  replay,
  scheduleDto,
} from "../../../server/src/cards/schedule.ts";
import { walk } from "../../../server/src/streak/walk.ts";
import { CARDS } from "./data/cards.ts";
import { DOCUMENTS } from "./data/material.ts";
import { CONCEPTS, MATCHES, MODULES, RELATIONS } from "./data/modules.ts";
import { SESSIONS } from "./data/sessions.ts";
import type { DemoConcept, DemoDocument, DemoNode } from "./data/types.ts";

/**
 * The demo's data in memory, built from the sample content when the page loads. Everything the
 * visitor changes lives here and is gone after a reload. Scheduling and the streak use the server's
 * own code (cards/schedule.ts, streak/walk.ts), so intervals and counts are the real ones.
 */

export const DAY = 24 * 3600 * 1000;
export const daysFromNow = (days: number) => new Date(Date.now() + days * DAY);

/** Local date as YYYY-MM-DD. */
export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function startOfDay(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

/** "Winter 2026/27" for the current semester, or the one before it. */
function semesterName(which: "current" | "previous"): string {
  const now = new Date();
  if (which === "previous") now.setMonth(now.getMonth() - 6);
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  if (month >= 4 && month <= 9) return `Summer ${year}`;
  const start = month >= 10 ? year : year - 1;
  return `Winter ${start}/${String(start + 1).slice(2)}`;
}

export interface ModuleRow {
  id: string;
  name: string;
  semester: string | null;
  lecturer: string | null;
  examDate: string | null;
  archivedAt: string | null;
  kind: ModuleKind;
  unlocking: boolean;
}

export interface NodeRow {
  id: string;
  moduleId: string;
  parentId: string | null;
  title: string;
}

export interface TermRow {
  id: string;
  nodeId: string;
  moduleId: string;
  label: string;
  conceptId: string;
  goal: LearningGoal | null;
  suggested: boolean;
  examHint: boolean;
  state: TermState;
  dismissed: boolean;
  unlockedAt: Date | null;
}

export interface RelationRow {
  id: string;
  from: string;
  to: string;
  type: RelationType;
  createdAt: Date;
}

export interface CardRow {
  id: string;
  status: CardStatus;
  kind: CardKind;
  front: string;
  back: string;
  moduleId: string;
  conceptId: string | null;
  sessionId: string | null;
  sectionId: string | null;
  createdAt: Date;
  reviews: ReviewRow[];
}

export interface SessionRow {
  id: string;
  kind: SessionKind;
  title: string;
  moduleId: string;
  nodeId: string | null;
  repeatTermId: string | null;
  forkedFromId: string | null;
  messages: ChatMessageDto[];
  createdAt: Date;
  updatedAt: Date;
}

export interface MatchRow {
  id: string;
  a: string;
  b: string;
  kind: ConceptMatchKind;
  confidence: ConceptMatchDto["confidence"];
  reason: string;
}

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${++counter}`;

/** Small seeded generator (mulberry32), so every visitor sees the same review history. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flattenNodes(moduleId: string, nodes: DemoNode[], parentId: string | null = null): NodeRow[] {
  return nodes.flatMap((n) => [
    { id: n.id, moduleId, parentId, title: n.title },
    ...flattenNodes(moduleId, n.children ?? [], n.id),
  ]);
}

export const termId = (moduleId: string, conceptId: string) => `${moduleId}:${conceptId}`;

function flattenTerms(moduleId: string, nodes: DemoNode[]): TermRow[] {
  return nodes.flatMap((n) => [
    ...(n.terms ?? []).map((t) => ({
      id: termId(moduleId, t.concept),
      nodeId: n.id,
      moduleId,
      label: CONCEPTS.find((c) => c.id === t.concept)?.name ?? t.concept,
      conceptId: t.concept,
      goal: t.goal,
      suggested: t.goal === null,
      examHint: t.examHint ?? false,
      state: t.state ?? ("in_rotation" as const),
      dismissed: false,
      unlockedAt: null,
    })),
    ...flattenTerms(moduleId, n.children ?? []),
  ]);
}

const LEARNED_GOALS: (LearningGoal | null)[] = ["long_term", "until_exam"];
/** Days of review history before today; the freeze covers one, so today can reach a 30-day streak. */
const HISTORY_DAYS = 30;
/** The day a streak freeze covered. */
const MISSED_DAY = -9;
export const DAILY_GOAL = 10;

function buildCards(terms: TermRow[], concepts: DemoConcept[]): CardRow[] {
  const definitions = terms
    .filter((t) => LEARNED_GOALS.includes(t.goal))
    .map((t): CardRow => {
      const concept = concepts.find((c) => c.id === t.conceptId);
      return {
        id: `def-${t.moduleId}-${t.conceptId}`,
        status: t.state === "in_rotation" ? "active" : "suspended",
        kind: "definition",
        front: concept?.name ?? t.label,
        back: concept?.short ?? "",
        moduleId: t.moduleId,
        conceptId: t.conceptId,
        sessionId: null,
        sectionId: firstSection(concept, t.moduleId),
        createdAt: new Date(),
        reviews: [],
      };
    });
  const questions = CARDS.map(
    (c, i): CardRow => ({
      id: `card-${i + 1}`,
      status: c.proposed
        ? "proposed"
        : terms.some((t) => t.moduleId === c.module && t.conceptId === c.concept && t.state !== "in_rotation")
          ? "suspended"
          : "active",
      kind: "question",
      front: c.front,
      back: c.back,
      moduleId: c.module,
      conceptId: c.concept ?? null,
      sessionId: c.session ?? null,
      sectionId: c.section ?? null,
      createdAt: new Date(),
      reviews: [],
    }),
  );
  return [...definitions, ...questions];
}

function firstSection(concept: DemoConcept | undefined, moduleId: string): string | null {
  const source = concept?.contexts.find((c) => c.module === moduleId)?.sources?.[0];
  return typeof source === "string" ? source : (source?.section ?? null);
}

/** Days before today on which a card joined, by module; the newest ones are still new today. */
function introducedDaysAgo(card: CardRow, index: number, session: SessionRow | undefined): number {
  if (card.conceptId === "container-image" || card.conceptId === "momentum") return 0;
  if (card.conceptId === "backpropagation" && card.kind === "definition") return 0;
  if (session) return Math.max(1, Math.round((Date.now() - session.createdAt.getTime()) / DAY));
  if (card.moduleId === "containers") return 10;
  if (card.moduleId === "linear-algebra") return HISTORY_DAYS;
  return HISTORY_DAYS - ((index * 5) % 26);
}

/** Plays the past month: every day all due cards are reviewed, except on the missed day. */
function playHistory(cards: CardRow[], sessions: SessionRow[]): void {
  const rand = random(59);
  const rate = (): Rating => {
    const r = rand();
    return r < 0.09 ? "again" : r < 0.24 ? "hard" : r < 0.86 ? "good" : "easy";
  };
  const active = cards.filter((c) => c.status === "active");
  active.forEach((card, i) => {
    const days = introducedDaysAgo(
      card,
      i,
      sessions.find((s) => s.id === card.sessionId),
    );
    const at = startOfDay(daysFromNow(-days));
    if (days > 0) at.setHours(16, i % 60);
    card.createdAt = at;
  });
  for (const card of cards)
    if (card.status === "proposed")
      card.createdAt = sessions.find((s) => s.id === card.sessionId)?.updatedAt ?? daysFromNow(-1);
    else if (card.status === "suspended") card.createdAt = daysFromNow(-12);

  for (let day = -HISTORY_DAYS; day < 0; day++) {
    if (day === MISSED_DAY) continue;
    const clock = startOfDay(daysFromNow(day));
    clock.setHours(18, Math.floor(rand() * 40));
    const end = endOfDay(clock);
    let open = active.filter((c) => c.createdAt <= end);
    // Learning steps bring a card back the same evening, so go round until nothing is due.
    for (let round = 0; round < 8 && open.length > 0; round++) {
      open = open.filter((card) => {
        const { due } = replay(card.createdAt, card.reviews).card;
        if (due > end) return false;
        if (due > clock) clock.setTime(due.getTime());
        clock.setSeconds(clock.getSeconds() + 8 + Math.floor(rand() * 14));
        if (clock >= end) return false;
        card.reviews.push({ rating: round > 0 ? "good" : rate(), reviewedAt: new Date(clock) });
        return true;
      });
    }
  }
}

function buildSessions(nodes: NodeRow[]): SessionRow[] {
  return SESSIONS.map((s) => {
    const start = daysFromNow(-s.daysAgo);
    return {
      id: s.id,
      kind: s.kind,
      title: nodes.find((n) => n.id === s.node)?.title ?? "",
      moduleId: s.module,
      nodeId: s.node,
      repeatTermId: null,
      forkedFromId: null,
      messages: s.messages.map((m, i) => ({
        ...m,
        id: `${s.id}-m${i + 1}`,
        channel: s.voice ? ("voice" as const) : ("text" as const),
        createdAt: new Date(start.getTime() + i * 90_000).toISOString(),
      })),
      createdAt: start,
      updatedAt: new Date(start.getTime() + s.messages.length * 90_000),
    };
  });
}

function build() {
  const nodes = MODULES.flatMap((m) => flattenNodes(m.id, m.outline));
  const terms = MODULES.flatMap((m) => flattenTerms(m.id, m.outline));
  const concepts = structuredClone(CONCEPTS);
  const sessions = buildSessions(nodes);
  const cards = buildCards(terms, concepts);
  playHistory(cards, sessions);
  // The lecture on images unlocked its first concept yesterday, the first chapter ten days ago.
  for (const t of terms)
    if (t.moduleId === "containers" && t.state === "in_rotation")
      t.unlockedAt = daysFromNow(t.conceptId === "container-image" ? -0.9 : -10);
  return {
    modules: MODULES.map(
      (m): ModuleRow => ({
        id: m.id,
        name: m.name,
        semester: m.semester && semesterName(m.semester),
        lecturer: m.lecturer,
        examDate: m.examIn === null ? null : dayKey(daysFromNow(m.examIn)),
        archivedAt: m.archived ? daysFromNow(-120).toISOString() : null,
        kind: m.kind,
        unlocking: m.unlocking ?? true,
      }),
    ),
    nodes,
    terms,
    concepts,
    relations: RELATIONS.map(
      ([from, type, to], i): RelationRow => ({
        id: `rel-${i + 1}`,
        from,
        to,
        type,
        createdAt: daysFromNow(-20),
      }),
    ),
    matches: MATCHES.map((m, i): MatchRow => ({ id: `match-${i + 1}`, ...m })),
    documents: structuredClone(DOCUMENTS) as DemoDocument[],
    sessions,
    cards,
  };
}

export const db = build();

// ---------- Cards, as in apps/server/src/cards/store.ts ----------

export interface LoadedCard {
  row: CardRow;
  dto: CardDto;
  replayed: Replayed;
}

const GOAL_ORDER: LearningGoal[] = ["long_term", "until_exam", "reference"];

export function goalOf(moduleId: string, conceptId: string | null): LearningGoal | null {
  const goals = db.terms
    .filter((t) => t.moduleId === moduleId && t.conceptId === conceptId && !t.dismissed)
    .map((t) => t.goal);
  return GOAL_ORDER.find((g) => goals.includes(g)) ?? null;
}

export function findSection(id: string | null) {
  for (const document of db.documents) {
    const section = document.sections.find((s) => s.id === id);
    if (section) return { document, section };
  }
  return null;
}

export function loadCard(row: CardRow): LoadedCard {
  const replayed = replay(row.createdAt, row.reviews);
  const source = findSection(row.sectionId);
  const session = db.sessions.find((s) => s.id === row.sessionId);
  return {
    row,
    replayed,
    dto: {
      id: row.id,
      status: row.status,
      kind: row.kind,
      front: row.front,
      back: row.back,
      lang: "en",
      moduleId: row.moduleId,
      moduleName: db.modules.find((m) => m.id === row.moduleId)?.name ?? null,
      conceptId: row.conceptId,
      conceptName: db.concepts.find((c) => c.id === row.conceptId)?.name ?? null,
      sessionId: session?.id ?? null,
      sessionTitle: session?.title ?? null,
      source: source && {
        sectionId: source.section.id,
        documentId: source.document.id,
        label: source.document.title,
        page: source.section.page,
      },
      goal: goalOf(row.moduleId, row.conceptId),
      retiredAt: null,
      schedule: scheduleDto(replayed),
      createdAt: row.createdAt.toISOString(),
    },
  };
}

export const loadCards = (keep: (card: CardRow) => boolean): LoadedCard[] =>
  db.cards.filter(keep).map(loadCard);

export const inRotation = (c: LoadedCard) => c.dto.status === "active" && c.dto.goal !== "reference";

/** A concept is learned in a module when all its cards there reached an interval of 21 days. */
export function conceptCards(moduleId: string, conceptId: string) {
  return loadCards((c) => c.moduleId === moduleId && c.conceptId === conceptId && c.status === "active");
}

export function isLearned(state: TermState, cards: LoadedCard[]): boolean {
  return (
    state === "in_rotation" && cards.length > 0 && cards.every((c) => intervalDays(c.replayed.card) >= 21)
  );
}

export function isLapsing(state: TermState, cards: LoadedCard[]): boolean {
  const since = daysFromNow(-14);
  const lapses = cards.flatMap((c) =>
    c.row.reviews.filter((r) => r.rating === "again" && r.reviewedAt >= since),
  );
  return state === "in_rotation" && lapses.length >= 3;
}

/** Makes the definition card of a concept the learner chose, and follows its state in the module. */
export function syncTermCards(term: TermRow): void {
  const status = term.state === "in_rotation" ? "active" : "suspended";
  const concept = db.concepts.find((c) => c.id === term.conceptId);
  const own = db.cards.filter((c) => c.moduleId === term.moduleId && c.conceptId === term.conceptId);
  for (const card of own) if (card.status === "active" || card.status === "suspended") card.status = status;
  if (LEARNED_GOALS.includes(term.goal) && concept && !own.some((c) => c.kind === "definition"))
    db.cards.push({
      id: newId("def"),
      status,
      kind: "definition",
      front: concept.name,
      back: concept.short,
      moduleId: term.moduleId,
      conceptId: concept.id,
      sessionId: null,
      sectionId: firstSection(concept, term.moduleId),
      createdAt: new Date(),
      reviews: [],
    });
}

// ---------- Streak, as in apps/server/src/streak/store.ts ----------

/** Past days never change, so they are computed once. */
let closedDays: { day: string; status: "done" | "auto" | "missed" }[] | null = null;

export function streak(dailyGoal: number): StreakDto {
  const now = new Date();
  const cards = loadCards((c) => c.status === "active")
    .filter(inRotation)
    .map((c) => ({ since: c.row.createdAt, timeline: dueTimeline(c.row.createdAt, c.row.reviews) }));
  const reviewsByDay = new Map<string, number>();
  for (const card of db.cards)
    for (const r of card.reviews) {
      const key = dayKey(r.reviewedAt);
      reviewsByDay.set(key, (reviewsByDay.get(key) ?? 0) + 1);
    }
  const dueOn = (day: Date) => {
    const start = startOfDay(day);
    const end = endOfDay(day);
    return cards.filter(({ since, timeline }) => {
      if (since > end) return false;
      const entry = timeline.filter((t) => t.from < start).at(-1) ?? timeline[0];
      return Boolean(entry && entry.due <= end);
    }).length;
  };
  const status = (due: number, reviews: number) =>
    due === 0 ? (reviews > 0 ? "done" : "auto") : reviews >= Math.min(dailyGoal, due) ? "done" : "open";

  closedDays ??= Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const day = daysFromNow(i - HISTORY_DAYS);
    const s = status(dueOn(day), reviewsByDay.get(dayKey(day)) ?? 0);
    return { day: dayKey(day), status: s === "open" ? ("missed" as const) : s };
  });
  const due = dueOn(now);
  const reviews = reviewsByDay.get(dayKey(now)) ?? 0;
  const state = status(due, reviews);
  return {
    ...walk({ closed: closedDays, today: dayKey(now), todayState: state }),
    goal: { reviews, due, dailyGoal, target: Math.min(dailyGoal, due), state },
  };
}
