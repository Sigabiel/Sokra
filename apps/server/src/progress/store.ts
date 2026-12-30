/** Reads what the progress statistics count: the review log, terms, and the messages of sessions. */
import type { ProgressDto, ToolActivity } from "@sokra/shared";
import type { DataContext } from "../db.ts";
import { dayKey } from "../streak/store.ts";
import { computeProgress } from "./compute.ts";

const LIVE = { deletedAt: null } as const;

export async function progress(ctx: DataContext, dailyGoal: number, now = new Date()): Promise<ProgressDto> {
  const { db } = ctx;
  const [modules, concepts, terms, cards, sessions, unlocks] = await Promise.all([
    db.module.findMany({ select: { id: true, name: true, examDate: true } }),
    db.concept.findMany({ select: { id: true, name: true } }),
    db.moduleTerm.findMany({
      where: { conceptId: { not: null } },
      select: {
        id: true,
        conceptId: true,
        state: true,
        goal: true,
        unlockedAt: true,
        deletedAt: true,
        outlineNode: { select: { moduleId: true, deletedAt: true } },
      },
    }),
    // Reviews of deleted cards happened too, so they count (as they do for the streak). Active cards
    // without a review matter as well: their concept is not learned yet.
    db.card.findMany({
      where: { OR: [{ reviews: { some: {} } }, { ...LIVE, status: "active" }] },
      select: {
        moduleId: true,
        conceptId: true,
        status: true,
        retiredAt: true,
        scheduleResetAt: true,
        createdAt: true,
        deletedAt: true,
        reviews: { select: { rating: true, reviewedAt: true, durationMs: true } },
      },
    }),
    db.session.findMany({
      where: { ...LIVE, kind: { in: ["study", "lecture"] } },
      select: {
        id: true,
        kind: true,
        title: true,
        moduleId: true,
        createdAt: true,
        outlineNode: { select: { title: true } },
        messages: {
          where: LIVE,
          select: { id: true, role: true, createdAt: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
      },
    }),
    // Parts can hold whole source passages, so they are read for lectures only.
    db.message.findMany({
      where: { ...LIVE, role: "assistant", session: { ...LIVE, kind: "lecture" } },
      select: { id: true, parts: true },
    }),
  ]);
  const unlocked = new Map<string, string[]>();
  for (const m of unlocks) {
    const { activity = [] } = (m.parts ?? {}) as { activity?: ToolActivity[] };
    const ids = activity.flatMap((a) =>
      a.tool === "propose_unlock" && a.status === "accepted" ? [a.termId] : [],
    );
    if (ids.length) unlocked.set(m.id, ids);
  }
  return computeProgress(
    {
      today: dayKey(now),
      dailyGoal,
      modules: modules.map((m) => ({
        id: m.id,
        name: m.name,
        // Stored as a plain date at midnight UTC.
        exam: m.examDate?.toISOString().slice(0, 10) ?? null,
      })),
      concepts,
      terms: terms.flatMap((t) =>
        t.conceptId
          ? {
              id: t.id,
              moduleId: t.outlineNode.moduleId,
              conceptId: t.conceptId,
              goal: t.deletedAt || t.outlineNode.deletedAt ? null : t.goal,
              unlockedAt: !t.deletedAt && t.state === "in_rotation" ? t.unlockedAt : null,
            }
          : [],
      ),
      cards: cards.map((c) => ({
        moduleId: c.moduleId,
        conceptId: c.conceptId,
        active: !c.deletedAt && c.status === "active",
        deleted: c.deletedAt !== null,
        retired: c.retiredAt !== null,
        createdAt: c.createdAt,
        resetAt: c.scheduleResetAt,
        reviews: c.reviews,
      })),
      sessions: sessions.map((s) => ({
        id: s.id,
        lecture: s.kind === "lecture",
        title: s.outlineNode?.title ?? s.title,
        moduleId: s.moduleId,
        createdAt: s.createdAt,
        messages: s.messages.map((m) => ({
          fromLearner: m.role === "user",
          at: m.createdAt,
          unlocked: unlocked.get(m.id) ?? [],
        })),
      })),
    },
    dayKey,
  );
}
