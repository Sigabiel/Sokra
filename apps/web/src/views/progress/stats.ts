/**
 * Adds up the progress data for a range and module. Pure and instant, so switching the range or the
 * module needs no request. Days are whole numbers (days since 1970) here; `dayDate` turns one into a
 * Date at midnight UTC, to be formatted with `timeZone: "UTC"`.
 */
import type { ConceptStanding, ProgressDto } from "@sokra/shared";

export const RANGES = ["7", "30", "12m", "all"] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = "30";

const DAY = 24 * 3600 * 1000;
/** Longer windows are charted per month. */
const MONTHLY_FROM = 92;

export const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY);
export const dayDate = (day: number) => new Date(day * DAY);
const fromParts = (year: number, month: number, date: number) => Date.UTC(year, month, date) / DAY;
/** 0 for Monday to 6 for Sunday. */
export const weekday = (day: number) => (dayDate(day).getUTCDay() + 6) % 7;
export const monthStart = (day: number, offset = 0) => {
  const d = dayDate(day);
  return fromParts(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
};
export const yearStart = (year: number) => fromParts(year, 0, 1);
export const yearOf = (day: number) => dayDate(day).getUTCFullYear();

export interface Visit {
  id: string;
  title: string;
  module: string | null;
  ms: number;
  concepts: { id: string; name: string }[];
}

export interface DayStats {
  reviews: number;
  forgot: number;
  cardMs: number;
  lectureMs: number;
  sessionMs: number;
  /** Ids of the concepts reviewed. */
  concepts: Set<string>;
  lectures: Visit[];
  sessions: Visit[];
}

export interface LectureStats {
  id: string;
  title: string;
  module: string | null;
  /** The last day it was worked on. */
  day: number;
  ms: number;
  concepts: { id: string; name: string; standing: ConceptStanding }[];
}

export interface Stats {
  today: number;
  first: number | null;
  goal: number;
  days: Map<number, DayStats>;
  /** Each concept once, also when several modules use it. */
  concepts: { id: string; name: string; added: number; learned: number | null }[];
  /** Newest first. */
  lectures: LectureStats[];
}

const empty = (): DayStats => ({
  reviews: 0,
  forgot: 0,
  cardMs: 0,
  lectureMs: 0,
  sessionMs: 0,
  concepts: new Set(),
  lectures: [],
  sessions: [],
});
const EMPTY = empty();

export const dayOf = (stats: Stats, day: number): DayStats => stats.days.get(day) ?? EMPTY;
export const timeOf = (d: DayStats) => d.cardMs + d.lectureMs + d.sessionMs;
export const isActiveDay = (d: DayStats) => d.reviews + d.lectures.length + d.sessions.length > 0;

export function buildStats(dto: ProgressDto, moduleId?: string): Stats {
  const inModule = (x: { moduleId: string | null }) => !moduleId || x.moduleId === moduleId;
  const moduleName = (id: string | null) => dto.modules.find((m) => m.id === id)?.name ?? null;
  const days = new Map<number, DayStats>();
  const at = (day: string) => {
    const key = dayNumber(day);
    const entry = days.get(key) ?? empty();
    days.set(key, entry);
    return entry;
  };

  for (const c of dto.cardDays.filter(inModule)) {
    const entry = at(c.day);
    entry.reviews += c.reviews;
    entry.forgot += c.forgot;
    entry.cardMs += c.ms;
    for (const index of c.concepts) {
      const concept = dto.concepts[index];
      if (concept) entry.concepts.add(concept.id);
    }
  }

  const lectures: LectureStats[] = [];
  for (const s of dto.sessions.filter(inModule)) {
    const module = moduleName(s.moduleId);
    const taught = new Map<string, LectureStats["concepts"][number]>();
    for (const d of s.days) {
      const concepts = d.concepts.flatMap((i) => dto.concepts[i] ?? []);
      const visit = { id: s.id, title: s.title, module, ms: d.ms, concepts };
      const entry = at(d.day);
      if (s.lecture) {
        entry.lectures.push(visit);
        entry.lectureMs += d.ms;
        for (const c of concepts) taught.set(c.id, c);
      } else {
        entry.sessions.push(visit);
        entry.sessionMs += d.ms;
      }
    }
    if (s.lecture)
      lectures.push({
        id: s.id,
        title: s.title,
        module,
        day: dayNumber(s.days.at(-1)?.day ?? dto.today),
        ms: s.days.reduce((sum, d) => sum + d.ms, 0),
        concepts: [...taught.values()],
      });
  }
  lectures.sort((a, b) => b.day - a.day);

  // A concept used in several modules is new with the first and learned with the last of them.
  const concepts = new Map<string, Stats["concepts"][number]>();
  for (const c of dto.concepts.filter(inModule)) {
    if (!c.added) continue;
    const added = dayNumber(c.added);
    const learned = c.learned ? dayNumber(c.learned) : null;
    const known = concepts.get(c.id);
    if (!known) concepts.set(c.id, { id: c.id, name: c.name, added, learned });
    else {
      known.added = Math.min(known.added, added);
      known.learned = known.learned === null || learned === null ? null : Math.max(known.learned, learned);
    }
  }

  const all = [...days.keys()];
  return {
    today: dayNumber(dto.today),
    first: all.length ? all.reduce((a, b) => Math.min(a, b)) : null,
    goal: dto.dailyGoal,
    days,
    concepts: [...concepts.values()],
    lectures,
  };
}

export interface Window {
  range: Range;
  /** First and last day, both included. */
  from: number;
  to: number;
  monthly: boolean;
  /** The same number of days before, for "more than before"; null when nothing can be compared. */
  previous: { from: number; to: number } | null;
}

export function windowOf(stats: Stats, range: Range): Window {
  const to = stats.today;
  if (range === "12m") return { range, from: monthStart(to, -11), to, monthly: true, previous: null };
  if (range === "all") {
    const from = Math.min(stats.first ?? to, to - 6);
    const monthly = to - from >= MONTHLY_FROM;
    return { range, from, to, monthly, previous: null };
  }
  const length = Number(range);
  const from = to - length + 1;
  // Comparing with a time before the learner started would only ever say "more".
  const comparable = stats.first !== null && stats.first <= from - length;
  return {
    range,
    from,
    to,
    monthly: false,
    previous: comparable ? { from: from - length, to: from - 1 } : null,
  };
}

export interface Totals {
  lectures: number;
  /** Concepts that joined, and how many of them a lecture taught. */
  added: number;
  addedInLectures: number;
  repeated: number;
  learned: number;
  reviews: number;
  /** Share of reviews remembered, 0 to 1; null without reviews. */
  remembered: number | null;
  ms: number;
  lectureMs: number;
  activeDays: number;
}

export function totals(stats: Stats, { from, to }: { from: number; to: number }): Totals {
  const inside = (day: number | null) => day !== null && day >= from && day <= to;
  const days = [...stats.days].filter(([day]) => inside(day)).map(([, d]) => d);
  const sum = (f: (d: DayStats) => number) => days.reduce((n, d) => n + f(d), 0);
  const reviews = sum((d) => d.reviews);
  const taught = new Set(days.flatMap((d) => d.lectures.flatMap((l) => l.concepts.map((c) => c.id))));
  const added = stats.concepts.filter((c) => inside(c.added));
  return {
    lectures: new Set(days.flatMap((d) => d.lectures.map((l) => l.id))).size,
    added: added.length,
    addedInLectures: added.filter((c) => taught.has(c.id)).length,
    repeated: new Set(days.flatMap((d) => [...d.concepts])).size,
    learned: stats.concepts.filter((c) => inside(c.learned)).length,
    reviews,
    remembered: reviews ? 1 - sum((d) => d.forgot) / reviews : null,
    ms: sum(timeOf),
    lectureMs: sum((d) => d.lectureMs),
    activeDays: days.filter(isActiveDay).length,
  };
}

export interface Bucket {
  /** First day of the bucket. */
  day: number;
  reviews: number;
  forgot: number;
  cardMs: number;
  lectureMs: number;
  sessionMs: number;
}

/** One bucket per day or month of the window, oldest first. */
export function buckets(stats: Stats, w: Window): Bucket[] {
  const starts: number[] = [];
  if (w.monthly) for (let m = monthStart(w.from); m <= w.to; m = monthStart(m, 1)) starts.push(m);
  else for (let d = w.from; d <= w.to; d++) starts.push(d);
  return starts.map((day, i) => {
    const bucket: Bucket = { day, reviews: 0, forgot: 0, cardMs: 0, lectureMs: 0, sessionMs: 0 };
    const end = Math.min(w.to + 1, starts[i + 1] ?? w.to + 1);
    for (let d = day; d < end; d++) {
      const x = dayOf(stats, d);
      bucket.reviews += x.reviews;
      bucket.forgot += x.forgot;
      bucket.cardMs += x.cardMs;
      bucket.lectureMs += x.lectureMs;
      bucket.sessionMs += x.sessionMs;
    }
    return bucket;
  });
}

/** How many concepts the learner had and had learned at the end of each day of the window. */
export function growth(stats: Stats, w: Window): { day: number; added: number; learned: number }[] {
  const count = (pick: (c: Stats["concepts"][number]) => number | null) => {
    const per = new Array<number>(w.to - w.from + 1).fill(0);
    for (const c of stats.concepts) {
      const day = pick(c);
      if (day === null || day > w.to) continue;
      const index = Math.max(0, day - w.from);
      per[index] = (per[index] ?? 0) + 1;
    }
    let total = 0;
    return per.map((n) => {
      total += n;
      return total;
    });
  };
  const learned = count((c) => c.learned);
  return count((c) => c.added).map((added, i) => ({ day: w.from + i, added, learned: learned[i] ?? 0 }));
}

/** Calendar shade by learning time: none, under 10 minutes, under 30, under an hour, more. */
export function level(d: DayStats): 0 | 1 | 2 | 3 | 4 {
  if (!isActiveDay(d)) return 0;
  const minutes = timeOf(d) / 60_000;
  return minutes < 10 ? 1 : minutes < 30 ? 2 : minutes < 60 ? 3 : 4;
}

/** The newest day with anything on it, else today. */
export function lastActiveDay(stats: Stats): number {
  let last: number | null = null;
  for (const [day, d] of stats.days) if (isActiveDay(d) && (last === null || day > last)) last = day;
  return last ?? stats.today;
}

/** A round step for an axis that fits `max` in at most four steps. */
export function axis(max: number, steps: readonly number[]): { step: number; top: number } {
  const step = steps.find((s) => s * 4 >= max) ?? Math.ceil(max / 4000) * 1000;
  return { step, top: Math.max(step * 2, Math.ceil(max / step) * step) };
}
