import type {
  ApiError,
  CardDto,
  CardOverview,
  CardProposalResult,
  ReviewCard,
  ReviewQueue,
} from "@sokra/shared";
import { RATINGS } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { ProviderError } from "../ai/providers.ts";
import type { AiContext } from "../ai/run.ts";
import { NothingToPropose, proposeCards, UnreadableAnswer } from "../cards/propose.ts";
import { endOfDay, preview } from "../cards/schedule.ts";
import { inRotation, loadCard, loadCards, overview, retireExpired } from "../cards/store.ts";
import { agentLanguage } from "../settings/store.ts";

const LIVE = { deletedAt: null } as const;
const STATUSES = ["proposed", "active", "dismissed"] as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const cardInput = z.object({
  moduleId: z.string(),
  front: text(2000),
  back: text(5000),
  conceptId: z.string().nullish(),
});
const cardUpdate = z.object({
  front: text(2000).optional(),
  back: text(5000).optional(),
  conceptId: z.string().nullish(),
});
const reviewInput = z.object({
  rating: z.enum(RATINGS),
  durationMs: z
    .number()
    .int()
    .min(0)
    .max(3600 * 1000)
    .optional(),
});
const acceptInput = z.object({ ids: z.array(z.string()).min(1).max(500) });
const proposeInput = z.object({ sessionId: z.string() });

class NotFound extends Error {}

function fail(c: Context, error: unknown) {
  if (error instanceof NotFound) return c.json<ApiError>({ error: error.message }, 404);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  if (error instanceof NothingToPropose) return c.json<ApiError>({ error: error.message }, 400);
  if (error instanceof UnreadableAnswer)
    return c.json<ApiError & { message: string }>(
      { error: "unreadable_answer", message: error.message },
      502,
    );
  if (error instanceof ProviderError)
    return c.json<ApiError & { message: string }>({ error: error.code, message: error.message }, 400);
  throw error;
}

/** Order of a review: short learning steps first, then reviews by due date, then new cards. */
function queueRank(card: CardDto): number {
  const { phase } = card.schedule;
  return phase === "learning" || phase === "relearning" ? 0 : phase === "review" ? 1 : 2;
}

export function cardRoutes(ctx: AiContext) {
  const { db, deviceId } = ctx;

  async function card(id: string) {
    const loaded = await loadCard(ctx, id);
    if (!loaded) throw new NotFound("card_not_found");
    return loaded;
  }

  async function checkConcept(conceptId: string | null | undefined) {
    if (!conceptId) return;
    const concept = await db.concept.findFirst({ where: { id: conceptId, ...LIVE } });
    if (!concept) throw new NotFound("concept_not_found");
  }

  async function contextFor(moduleId: string | null, conceptId: string | null) {
    if (!moduleId || !conceptId) return null;
    const context = await db.conceptContext.findFirst({ where: { moduleId, conceptId, ...LIVE } });
    return context?.id ?? null;
  }

  return new Hono()
    .get("/", async (c) => {
      const moduleId = c.req.query("moduleId");
      const sessionId = c.req.query("sessionId");
      const status = (c.req.query("status") ?? "proposed,active")
        .split(",")
        .filter((s): s is (typeof STATUSES)[number] => (STATUSES as readonly string[]).includes(s));
      await retireExpired(ctx);
      const cards = await loadCards(ctx, {
        status: { in: status },
        ...(moduleId ? { moduleId } : {}),
        ...(sessionId ? { sessionId } : {}),
      });
      return c.json<CardDto[]>(cards.map((card) => card.dto));
    })
    .get("/overview", async (c) => c.json<CardOverview>(await overview(ctx)))
    .get("/queue", async (c) => {
      const moduleId = c.req.query("moduleId");
      const now = new Date();
      await retireExpired(ctx, now);
      const cards = (
        await loadCards(ctx, { status: "active", retiredAt: null, ...(moduleId ? { moduleId } : {}) })
      ).filter(inRotation);
      const due = cards
        .filter((card) => card.replayed.card.due <= now)
        .sort(
          (a, b) =>
            queueRank(a.dto) - queueRank(b.dto) ||
            a.replayed.card.due.getTime() - b.replayed.card.due.getTime() ||
            a.dto.createdAt.localeCompare(b.dto.createdAt),
        );
      const later = cards.filter(
        (card) => card.replayed.card.due > now && card.replayed.card.due <= endOfDay(now),
      );
      return c.json<ReviewQueue>({
        cards: due.map<ReviewCard>((card) => ({ ...card.dto, next: preview(card.replayed.card, now) })),
        laterToday: later.length,
      });
    })
    .post("/propose", async (c) => {
      try {
        const { sessionId } = proposeInput.parse(await c.req.json());
        const session = await db.session.findFirst({ where: { id: sessionId, ...LIVE } });
        if (!session) throw new NotFound("session_not_found");
        return c.json<CardProposalResult>({ proposed: await proposeCards(ctx, sessionId) });
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/accept", async (c) => {
      try {
        const { ids } = acceptInput.parse(await c.req.json());
        await db.card.updateMany({
          where: { id: { in: ids }, status: "proposed", ...LIVE },
          data: { status: "active", deviceId },
        });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/", async (c) => {
      try {
        const body = cardInput.parse(await c.req.json());
        const module = await db.module.findFirst({ where: { id: body.moduleId, ...LIVE } });
        if (!module) throw new NotFound("module_not_found");
        await checkConcept(body.conceptId);
        const settings = ctx.settings.get();
        const created = await db.card.create({
          data: {
            status: "active",
            moduleId: module.id,
            conceptId: body.conceptId ?? null,
            conceptContextId: await contextFor(module.id, body.conceptId ?? null),
            front: body.front,
            back: body.back,
            lang: agentLanguage(settings)?.code ?? settings.language.app,
            deviceId,
          },
        });
        return c.json<CardDto>((await card(created.id)).dto, 201);
      } catch (error) {
        return fail(c, error);
      }
    })
    .patch("/:id", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        const body = cardUpdate.parse(await c.req.json());
        await checkConcept(body.conceptId);
        const conceptId = body.conceptId === undefined ? current.row.conceptId : body.conceptId;
        await db.card.update({
          where: { id: current.row.id },
          data: {
            ...(body.front !== undefined ? { front: body.front } : {}),
            ...(body.back !== undefined ? { back: body.back } : {}),
            conceptId,
            conceptContextId: await contextFor(current.row.moduleId, conceptId),
            deviceId,
          },
        });
        return c.json<CardDto>((await card(current.row.id)).dto);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/accept", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        await db.card.update({ where: { id: current.row.id }, data: { status: "active", deviceId } });
        return c.json<CardDto>((await card(current.row.id)).dto);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/dismiss", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        if (current.row.status !== "proposed") return c.json<ApiError>({ error: "not_a_proposal" }, 400);
        await db.card.update({ where: { id: current.row.id }, data: { status: "dismissed", deviceId } });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .delete("/:id", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        await db.card.update({ where: { id: current.row.id }, data: { deletedAt: new Date(), deviceId } });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/review", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        if (!inRotation(current)) return c.json<ApiError>({ error: "card_not_in_rotation" }, 400);
        const body = reviewInput.parse(await c.req.json());
        await db.reviewEvent.create({
          data: {
            cardId: current.row.id,
            rating: body.rating,
            durationMs: body.durationMs ?? null,
            deviceId,
          },
        });
        return c.json<CardDto>((await card(current.row.id)).dto);
      } catch (error) {
        return fail(c, error);
      }
    });
}
