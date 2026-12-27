/**
 * Where a concept stands in a module, and what that means for its cards (see docs/architecture.md,
 * "Lectures and unlocking concepts"): in rotation → its cards are scheduled (active); not covered
 * yet or known → kept but suspended. The term state is the source; card statuses follow it.
 */
import type { DataContext } from "../db.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import type { TermState } from "../generated/prisma/enums.ts";

const LIVE = { deletedAt: null } as const;
type Db = DataContext["db"] | Prisma.TransactionClient;
type Ctx = { db: Db; deviceId: string };

/**
 * Brings the cards of a module (or of one concept in it) in line with the states of its terms.
 * Only active and suspended cards move; proposals and dismissed cards stay as they are. Cards
 * without a concept are never suspended. A concept with several terms in the module counts as in
 * rotation when any of them is.
 */
export async function reconcileCards(ctx: Ctx, moduleId: string, conceptId?: string): Promise<void> {
  const { db, deviceId } = ctx;
  const terms = await db.moduleTerm.findMany({
    where: {
      ...LIVE,
      conceptId: conceptId ?? { not: null },
      outlineNode: { ...LIVE, moduleId },
    },
    select: { conceptId: true, state: true },
  });
  const rotating = new Set<string>();
  const all = new Set<string>();
  for (const t of terms) {
    if (!t.conceptId) continue;
    all.add(t.conceptId);
    if (t.state === "in_rotation") rotating.add(t.conceptId);
  }
  const locked = [...all].filter((id) => !rotating.has(id));
  if (rotating.size)
    await db.card.updateMany({
      where: { ...LIVE, moduleId, conceptId: { in: [...rotating] }, status: "suspended" },
      data: { status: "active", deviceId },
    });
  if (locked.length)
    await db.card.updateMany({
      where: { ...LIVE, moduleId, conceptId: { in: locked }, status: "active" },
      data: { status: "suspended", deviceId },
    });
}

/**
 * Sets the state of a term and of the other terms of the same concept in its module, then moves
 * the concept's cards along. Unlocking stamps `unlockedAt` (for the daily pace).
 */
export async function setTermState(
  ctx: Ctx,
  termId: string,
  state: TermState,
  now = new Date(),
): Promise<{ moduleId: string; conceptId: string | null }> {
  const { db, deviceId } = ctx;
  const term = await db.moduleTerm.findFirstOrThrow({
    where: { id: termId, ...LIVE },
    include: { outlineNode: { select: { moduleId: true } } },
  });
  const moduleId = term.outlineNode.moduleId;
  const where = term.conceptId
    ? { ...LIVE, conceptId: term.conceptId, outlineNode: { ...LIVE, moduleId } }
    : { id: term.id };
  const unlocking = state === "in_rotation" && term.state !== "in_rotation";
  await db.moduleTerm.updateMany({
    where,
    data: { state, ...(unlocking ? { unlockedAt: now } : {}), suggested: false, deviceId },
  });
  if (term.conceptId) await reconcileCards(ctx, moduleId, term.conceptId);
  return { moduleId, conceptId: term.conceptId };
}

/**
 * Accepting a card from a study session covers its concept: the learner worked on it with the tutor
 * and wants to keep it, so in a module that unlocks concepts it joins the rotation. Cards from a
 * lecture wait for the unlock proposal, and known concepts stay known. Pass proposals only.
 */
export async function coverFromSessions(ctx: Ctx, cardIds: string[], now = new Date()): Promise<void> {
  const { db, deviceId } = ctx;
  const cards = await db.card.findMany({
    where: {
      ...LIVE,
      id: { in: cardIds },
      conceptId: { not: null },
      session: { kind: "study" },
      module: { unlocking: true },
    },
    select: { moduleId: true, conceptId: true },
    distinct: ["moduleId", "conceptId"],
  });
  for (const { moduleId, conceptId } of cards) {
    if (!moduleId || !conceptId) continue;
    // Not setTermState: an undecided proposal stays one, since no learning goal was chosen.
    await db.moduleTerm.updateMany({
      where: { ...LIVE, conceptId, state: "not_covered", outlineNode: { ...LIVE, moduleId } },
      data: { state: "in_rotation", unlockedAt: now, deviceId },
    });
    await reconcileCards(ctx, moduleId, conceptId);
  }
}

/**
 * Brings single cards in line with their concept after they were accepted, written by hand, or given
 * another concept or module. A card waits (suspended) while its concept is not in rotation; a card
 * whose concept has no term in the module, or that has no concept, is scheduled. In a module without
 * unlocking, active cards stay active.
 */
export async function settleCards(ctx: Ctx, cardIds: string[]): Promise<void> {
  const { db, deviceId } = ctx;
  const cards = await db.card.findMany({
    where: { ...LIVE, id: { in: cardIds }, status: { in: ["active", "suspended"] } },
    select: {
      id: true,
      status: true,
      moduleId: true,
      conceptId: true,
      module: { select: { unlocking: true } },
    },
  });
  for (const card of cards) {
    const terms =
      card.moduleId && card.conceptId
        ? await db.moduleTerm.findMany({
            where: { ...LIVE, conceptId: card.conceptId, outlineNode: { ...LIVE, moduleId: card.moduleId } },
            select: { state: true },
          })
        : [];
    const locked = terms.length > 0 && terms.every((t) => t.state !== "in_rotation");
    const status = locked && (card.module?.unlocking || card.status === "suspended") ? "suspended" : "active";
    if (status !== card.status) await db.card.update({ where: { id: card.id }, data: { status, deviceId } });
  }
}

/**
 * After two concepts were merged, a module can hold terms of the one concept in different states.
 * In rotation wins (its cards have a history), then known; the cards follow.
 */
export async function alignStates(ctx: Ctx, conceptId: string): Promise<void> {
  const { db, deviceId } = ctx;
  const terms = await db.moduleTerm.findMany({
    where: { ...LIVE, conceptId, outlineNode: LIVE },
    select: { id: true, state: true, outlineNode: { select: { moduleId: true } } },
  });
  for (const moduleId of new Set(terms.map((t) => t.outlineNode.moduleId))) {
    const own = terms.filter((t) => t.outlineNode.moduleId === moduleId);
    const state = strongest(own.map((t) => t.state));
    const change = own.filter((t) => t.state !== state).map((t) => t.id);
    if (!change.length) continue;
    await db.moduleTerm.updateMany({ where: { id: { in: change } }, data: { state, deviceId } });
    await reconcileCards(ctx, moduleId, conceptId);
  }
}

function strongest(states: TermState[]): TermState {
  return states.includes("in_rotation") ? "in_rotation" : states.includes("known") ? "known" : "not_covered";
}

/**
 * Switches unlocking for a module. On: concepts in rotation that were not learned in Sokra yet go
 * back to "not covered" (cards suspended); concepts with a reviewed card or an accepted card from a
 * study session stay in rotation. Off: every concept not covered goes into the rotation, as without
 * unlocking. Known concepts stay known. The migration material_unlocking did the same in SQL.
 */
export async function setUnlocking(ctx: Ctx, moduleId: string, on: boolean): Promise<void> {
  const { db, deviceId } = ctx;
  await db.module.update({ where: { id: moduleId }, data: { unlocking: on, deviceId } });
  // Dismissed proposals too, so a restored one has the state of a new term.
  const terms = await db.moduleTerm.findMany({
    where: { outlineNode: { ...LIVE, moduleId } },
    select: { id: true, conceptId: true, state: true },
  });
  if (on) {
    const reviewed = await db.card.findMany({
      where: {
        ...LIVE,
        moduleId,
        conceptId: { not: null },
        OR: [{ reviews: { some: {} } }, { status: "active", session: { kind: "study" } }],
      },
      select: { conceptId: true },
    });
    const practised = new Set(reviewed.map((c) => c.conceptId));
    const reset = terms
      .filter((t) => t.state === "in_rotation" && !(t.conceptId && practised.has(t.conceptId)))
      .map((t) => t.id);
    if (reset.length)
      await db.moduleTerm.updateMany({
        where: { id: { in: reset } },
        data: { state: "not_covered", deviceId },
      });
  } else {
    await db.moduleTerm.updateMany({
      where: { id: { in: terms.filter((t) => t.state === "not_covered").map((t) => t.id) } },
      data: { state: "in_rotation", deviceId },
    });
  }
  await reconcileCards(ctx, moduleId);
}

/**
 * The state a new term of a module starts in: not covered when the module unlocks one by one, unless
 * its concept already has a term there, whose state it shares.
 */
export async function initialTermState(db: Db, moduleId: string, conceptId?: string): Promise<TermState> {
  if (conceptId) {
    const same = await db.moduleTerm.findMany({
      where: { ...LIVE, conceptId, outlineNode: { ...LIVE, moduleId } },
      select: { state: true },
    });
    if (same.length) return strongest(same.map((t) => t.state));
  }
  const module = await db.module.findFirst({ where: { id: moduleId }, select: { unlocking: true } });
  return module?.unlocking ? "not_covered" : "in_rotation";
}
