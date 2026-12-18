/**
 * Definition cards: every concept the learner chose to learn (a term with goal "long term" or "until
 * exam") gets one card per module with the concept's name on the front and its definition on the back.
 * They are made without asking, since choosing the goal already was the decision. A definition card
 * the learner deleted is not made again; one they edited is no longer kept in step with the concept.
 * A concept that is not in the review rotation (no term of it in the module is "in rotation": it is
 * known, or not covered by a lecture yet) gets its card suspended: kept, but not scheduled.
 */
import type { DataContext } from "../db.ts";
import type { Prisma } from "../generated/prisma/client.ts";

const LIVE = { deletedAt: null } as const;
const LEARNED = ["long_term", "until_exam"] as const;

type Db = DataContext["db"] | Prisma.TransactionClient;

/** The definition a card shows: the general one, else how the module uses the concept. */
export function definitionBack(shortDefinition: string, inContext: string | null | undefined): string {
  return shortDefinition.trim() || inContext?.trim() || "";
}

/**
 * Makes the missing definition cards (for one module, or all). Returns how many were made.
 * Concepts without any definition get none until one is written. Accepts a transaction client.
 */
export async function syncDefinitionCards(
  ctx: { db: Db; deviceId: string },
  moduleId?: string,
): Promise<number> {
  const { db, deviceId } = ctx;
  const terms = await db.moduleTerm.findMany({
    where: {
      ...LIVE,
      goal: { in: [...LEARNED] },
      conceptId: { not: null },
      concept: LIVE,
      outlineNode: { ...LIVE, module: LIVE, ...(moduleId ? { moduleId } : {}) },
    },
    select: { conceptId: true, state: true, outlineNode: { select: { moduleId: true } } },
  });
  const wanted = new Map<string, { moduleId: string; conceptId: string; locked: boolean }>();
  for (const t of terms) {
    if (!t.conceptId) continue;
    const key = `${t.outlineNode.moduleId}:${t.conceptId}`;
    wanted.set(key, {
      moduleId: t.outlineNode.moduleId,
      conceptId: t.conceptId,
      locked: (wanted.get(key)?.locked ?? true) && t.state !== "in_rotation",
    });
  }
  if (wanted.size === 0) return 0;

  // Deleted ones count too: the learner removed them on purpose.
  const existing = await db.card.findMany({
    where: {
      kind: "definition",
      conceptId: { in: [...new Set([...wanted.values()].map((w) => w.conceptId))] },
    },
    select: { moduleId: true, conceptId: true },
  });
  for (const card of existing) wanted.delete(`${card.moduleId}:${card.conceptId}`);
  if (wanted.size === 0) return 0;

  const concepts = await db.concept.findMany({
    where: { id: { in: [...new Set([...wanted.values()].map((w) => w.conceptId))] } },
    select: {
      id: true,
      name: true,
      shortDefinition: true,
      lang: true,
      contexts: {
        where: LIVE,
        select: { id: true, moduleId: true, definitionInContext: true, sourceSectionIds: true },
      },
    },
  });
  const byId = new Map(concepts.map((c) => [c.id, c]));
  let made = 0;
  for (const { moduleId: module, conceptId, locked } of wanted.values()) {
    const concept = byId.get(conceptId);
    if (!concept) continue;
    const context = concept.contexts.find((c) => c.moduleId === module);
    const back = definitionBack(concept.shortDefinition, context?.definitionInContext);
    if (!back) continue;
    const sources = Array.isArray(context?.sourceSectionIds) ? context.sourceSectionIds : [];
    await db.card.create({
      data: {
        status: locked ? "suspended" : "active",
        kind: "definition",
        moduleId: module,
        conceptId,
        conceptContextId: context?.id ?? null,
        sourceSectionId: typeof sources[0] === "string" ? sources[0] : null,
        front: concept.name,
        back,
        lang: concept.lang,
        deviceId,
      },
    });
    made++;
  }
  return made;
}

/**
 * Keeps definition cards in step after the concept's name or definition changed. Only cards that
 * still show the old text are updated, so the learner's own wording wins.
 */
export async function refreshDefinitionCards(
  db: Db,
  deviceId: string,
  conceptId: string,
  before: { name: string; shortDefinition: string },
  after: { name: string; shortDefinition: string },
): Promise<void> {
  if (before.name !== after.name) {
    await db.card.updateMany({
      where: { conceptId, kind: "definition", front: before.name, ...LIVE },
      data: { front: after.name, deviceId },
    });
  }
  if (before.shortDefinition !== after.shortDefinition && after.shortDefinition.trim()) {
    const cards = await db.card.findMany({
      where: { conceptId, kind: "definition", ...LIVE },
      select: { id: true, back: true, conceptContext: { select: { definitionInContext: true } } },
    });
    for (const card of cards) {
      const old = definitionBack(before.shortDefinition, card.conceptContext?.definitionInContext);
      if (card.back !== old) continue;
      await db.card.update({
        where: { id: card.id },
        data: { back: after.shortDefinition.trim(), deviceId },
      });
    }
  }
}

/** After a merge: one definition card per module stays (the oldest, which has the longest history). */
export async function dedupeDefinitionCards(db: Db, deviceId: string, conceptId: string, now: Date) {
  const cards = await db.card.findMany({
    where: { conceptId, kind: "definition", ...LIVE },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, moduleId: true },
  });
  const seen = new Set<string | null>();
  for (const card of cards) {
    if (!seen.has(card.moduleId)) {
      seen.add(card.moduleId);
      continue;
    }
    await db.card.update({ where: { id: card.id }, data: { deletedAt: now, deviceId } });
  }
}
