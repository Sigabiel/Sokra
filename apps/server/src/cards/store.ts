/** Reading cards with what the views need: module, concept, source, learning goal and FSRS state. */
import type { CardDto, CardOverview, LearningGoal, ModuleCardStats } from "@sokra/shared";
import type { DataContext } from "../db.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import { endOfDay, type Replayed, replay, retention, scheduleDto } from "./schedule.ts";

const LIVE = { deletedAt: null } as const;
const DAY = 24 * 3600 * 1000;

const include = {
  module: { select: { name: true, examDate: true } },
  concept: { select: { name: true } },
  session: { select: { title: true } },
  reviews: { select: { rating: true, reviewedAt: true } },
} satisfies Prisma.CardInclude;

type CardRow = Prisma.CardGetPayload<{ include: typeof include }>;

export interface LoadedCard {
  row: CardRow;
  dto: CardDto;
  replayed: Replayed;
}

/** When a concept has terms with different goals in one module, the longest-lasting one counts. */
const GOAL_ORDER: LearningGoal[] = ["long_term", "until_exam", "reference"];

/** Learning goal per "moduleId:conceptId". */
async function goals(ctx: DataContext, rows: { moduleId: string | null; conceptId: string | null }[]) {
  const conceptIds = [...new Set(rows.map((r) => r.conceptId).filter((id): id is string => Boolean(id)))];
  const result = new Map<string, LearningGoal>();
  if (conceptIds.length === 0) return result;
  const terms = await ctx.db.moduleTerm.findMany({
    where: { conceptId: { in: conceptIds }, goal: { not: null }, ...LIVE, outlineNode: LIVE },
    select: { conceptId: true, goal: true, outlineNode: { select: { moduleId: true } } },
  });
  for (const t of terms) {
    if (!t.goal || !t.conceptId) continue;
    const key = `${t.outlineNode.moduleId}:${t.conceptId}`;
    const current = result.get(key);
    if (!current || GOAL_ORDER.indexOf(t.goal) < GOAL_ORDER.indexOf(current)) result.set(key, t.goal);
  }
  return result;
}

async function sources(ctx: DataContext, rows: { sourceSectionId: string | null }[]) {
  const ids = [...new Set(rows.map((r) => r.sourceSectionId).filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map<string, CardDto["source"]>();
  const sections = await ctx.db.section.findMany({
    where: { id: { in: ids } },
    select: { id: true, documentId: true, pageStart: true, document: { select: { title: true } } },
  });
  return new Map(
    sections.map((s) => [
      s.id,
      { sectionId: s.id, documentId: s.documentId, label: s.document.title, page: s.pageStart },
    ]),
  );
}

export async function loadCards(ctx: DataContext, where: Prisma.CardWhereInput): Promise<LoadedCard[]> {
  const rows = await ctx.db.card.findMany({
    where: { ...LIVE, ...where },
    include,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const [goalMap, sourceMap] = await Promise.all([goals(ctx, rows), sources(ctx, rows)]);
  return rows.map((row) => {
    // "Reset schedule" keeps the log but starts FSRS over from the reset.
    const since = row.scheduleResetAt ?? row.createdAt;
    const reviews = row.scheduleResetAt ? row.reviews.filter((r) => r.reviewedAt >= since) : row.reviews;
    const replayed = replay(since, reviews);
    const dto: CardDto = {
      id: row.id,
      status: row.status,
      kind: row.kind,
      front: row.front,
      back: row.back,
      lang: row.lang,
      moduleId: row.moduleId,
      moduleName: row.module?.name ?? null,
      conceptId: row.conceptId,
      conceptName: row.concept?.name ?? null,
      sessionId: row.sessionId,
      sessionTitle: row.session?.title ?? null,
      source: row.sourceSectionId ? (sourceMap.get(row.sourceSectionId) ?? null) : null,
      goal: row.conceptId ? (goalMap.get(`${row.moduleId}:${row.conceptId}`) ?? null) : null,
      retiredAt: row.retiredAt?.toISOString() ?? null,
      schedule: scheduleDto(replayed),
      createdAt: row.createdAt.toISOString(),
    };
    return { row, dto, replayed };
  });
}

export async function loadCard(ctx: DataContext, id: string): Promise<LoadedCard | null> {
  return (await loadCards(ctx, { id }))[0] ?? null;
}

/** Whether a card is learned at all: active, not retired, and its concept not marked reference only. */
export function inRotation(card: LoadedCard): boolean {
  return card.dto.status === "active" && !card.dto.retiredAt && card.dto.goal !== "reference";
}

/**
 * Retires until-exam cards whose module's exam is over. Retired cards are kept (and come back if the
 * learner changes the goal or the exam date), they are only no longer scheduled.
 */
export async function retireExpired(ctx: DataContext, now = new Date()): Promise<void> {
  const cards = await loadCards(ctx, { status: "active" });
  const retire: string[] = [];
  const restore: string[] = [];
  for (const c of cards) {
    const exam = c.row.module?.examDate;
    // The exam day itself still counts; cards retire the day after.
    const over = Boolean(exam && exam.getTime() + DAY <= now.getTime());
    const shouldRetire = c.dto.goal === "until_exam" && over;
    if (shouldRetire && !c.row.retiredAt) retire.push(c.row.id);
    if (!shouldRetire && c.row.retiredAt) restore.push(c.row.id);
  }
  if (retire.length)
    await ctx.db.card.updateMany({
      where: { id: { in: retire } },
      data: { retiredAt: now, deviceId: ctx.deviceId },
    });
  if (restore.length)
    await ctx.db.card.updateMany({
      where: { id: { in: restore } },
      data: { retiredAt: null, deviceId: ctx.deviceId },
    });
}

/** Due counts, open proposals and retention, overall and per module. */
export async function overview(ctx: DataContext, now = new Date()): Promise<CardOverview> {
  await retireExpired(ctx, now);
  // Suspended cards count for what was reviewed (their concept may have left the rotation), never as due.
  const cards = await loadCards(ctx, { status: { in: ["active", "suspended", "proposed"] } });
  const modules = await ctx.db.module.findMany({
    where: { ...LIVE, archivedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, examDate: true },
  });
  const today = endOfDay(now);
  const monthAgo = new Date(now.getTime() - 30 * DAY);
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);

  const stats = new Map<string, ModuleCardStats & { recalls: { passed: boolean }[] }>(
    modules.map((m) => [
      m.id,
      {
        moduleId: m.id,
        moduleName: m.name,
        examDate: m.examDate?.toISOString().slice(0, 10) ?? null,
        cards: 0,
        due: 0,
        dueNew: 0,
        reviewed: 0,
        retention: null,
        recalls: [],
      },
    ]),
  );
  let due = 0;
  let dueNew = 0;
  let reviewsToday = 0;
  const allRecalls: { passed: boolean }[] = [];
  const proposalSessions = new Map<string, CardOverview["proposalSessions"][number]>();
  let proposals = 0;

  for (const c of cards) {
    if (c.dto.status === "proposed") {
      proposals++;
      if (c.row.sessionId) {
        const entry = proposalSessions.get(c.row.sessionId) ?? {
          sessionId: c.row.sessionId,
          title: c.dto.sessionTitle ?? "",
          moduleName: c.dto.moduleName,
          count: 0,
        };
        entry.count++;
        proposalSessions.set(c.row.sessionId, entry);
      }
      continue;
    }
    reviewsToday += c.row.reviews.filter((r) => r.reviewedAt >= startOfDay).length;
    const recent = c.replayed.recalls.filter((r) => r.at >= monthAgo);
    allRecalls.push(...recent);
    const m = c.row.moduleId ? stats.get(c.row.moduleId) : undefined;
    if (m) m.recalls.push(...recent);
    if (m && c.row.reviews.length > 0) m.reviewed++;
    if (!inRotation(c)) continue;
    const isDue = c.replayed.card.due <= today;
    const isNew = c.dto.schedule.phase === "new";
    if (m) m.cards++;
    if (isDue) {
      due++;
      if (isNew) dueNew++;
      if (m) {
        m.due++;
        if (isNew) m.dueNew++;
      }
    }
  }

  return {
    due,
    dueNew,
    proposals,
    proposalSessions: [...proposalSessions.values()].sort((a, b) => b.sessionId.localeCompare(a.sessionId)),
    retention: retention(allRecalls),
    reviewsToday,
    modules: [...stats.values()].map(({ recalls, ...m }) => ({ ...m, retention: retention(recalls) })),
  };
}
