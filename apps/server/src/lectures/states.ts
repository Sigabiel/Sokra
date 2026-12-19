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
 * Switches unlocking for a module. On: concepts in rotation whose cards have no reviews yet go back
 * to "not covered" (cards suspended); concepts already practised stay in rotation. Off: every
 * concept not covered goes into the rotation, as without unlocking. Known concepts stay known.
 */
export async function setUnlocking(ctx: Ctx, moduleId: string, on: boolean): Promise<void> {
  const { db, deviceId } = ctx;
  await db.module.update({ where: { id: moduleId }, data: { unlocking: on, deviceId } });
  const terms = await db.moduleTerm.findMany({
    where: { ...LIVE, outlineNode: { ...LIVE, moduleId } },
    select: { id: true, conceptId: true, state: true },
  });
  if (on) {
    const reviewed = await db.card.findMany({
      where: { ...LIVE, moduleId, conceptId: { not: null }, reviews: { some: {} } },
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

/** The state a new term of a module starts in: not covered when the module unlocks one by one. */
export async function initialTermState(db: Db, moduleId: string): Promise<TermState> {
  const module = await db.module.findFirst({ where: { id: moduleId }, select: { unlocking: true } });
  return module?.unlocking ? "not_covered" : "in_rotation";
}
