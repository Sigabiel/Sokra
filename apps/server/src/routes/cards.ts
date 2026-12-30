import type {
  ApiError,
  CardDto,
  CardOverview,
  CardPage,
  CardProposalResult,
  ReviewCard,
  ReviewQueue,
} from "@sokra/shared";
import { CARD_FILTER_STATES, CARD_SORTS, RATINGS } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { ProviderError } from "../ai/providers.ts";
import type { AiContext } from "../ai/run.ts";
import { NothingToPropose, proposeCards, UnreadableAnswer } from "../cards/propose.ts";
import { endOfDay, reviewCardDto } from "../cards/schedule.ts";
import { inRotation, type LoadedCard, loadCard, loadCards, overview, retireExpired } from "../cards/store.ts";
import { coverFromSessions, settleCards } from "../lectures/states.ts";
import { agentLanguage } from "../settings/store.ts";

const LIVE = { deletedAt: null } as const;
const STATUSES = ["proposed", "active", "dismissed", "suspended"] as const;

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
const pageQuery = z.object({
  moduleId: z.string().optional(),
  conceptId: z.string().optional(),
  sessionId: z.string().optional(),
  state: z.enum(CARD_FILTER_STATES).default("all"),
  q: z.string().trim().max(200).optional(),
  sort: z.enum(CARD_SORTS).default("due"),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(5000).default(50),
});
const bulkInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept"), ids: z.array(z.string()).min(1).max(5000) }),
  z.object({ action: z.literal("delete"), ids: z.array(z.string()).min(1).max(5000) }),
  z.object({ action: z.literal("resetSchedule"), ids: z.array(z.string()).min(1).max(5000) }),
  z.object({
    action: z.literal("setConcept"),
    ids: z.array(z.string()).min(1).max(5000),
    conceptId: z.string().nullable(),
  }),
  z.object({
    action: z.literal("moveModule"),
    ids: z.array(z.string()).min(1).max(5000),
    moduleId: z.string(),
  }),
]);

/** Lowercase without accents, so "schrodinger" finds "Schrödinger". */
function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function matchesState(card: LoadedCard, state: (typeof CARD_FILTER_STATES)[number]): boolean {
  const { status, retiredAt, schedule } = card.dto;
  switch (state) {
    case "all":
      return true;
    case "proposed":
      return status === "proposed";
    case "paused":
      return status === "suspended";
    case "retired":
      return status === "active" && Boolean(retiredAt);
    case "learning":
      return (
        status === "active" &&
        !retiredAt &&
        (schedule.phase === "learning" || schedule.phase === "relearning")
      );
    default:
      return status === "active" && !retiredAt && schedule.phase === state;
  }
}

function compare(sort: (typeof CARD_SORTS)[number]) {
  return (a: LoadedCard, b: LoadedCard): number => {
    if (sort === "alpha") return a.dto.front.localeCompare(b.dto.front);
    if (sort === "newest") return b.dto.createdAt.localeCompare(a.dto.createdAt);
    if (sort === "oldest") return a.dto.createdAt.localeCompare(b.dto.createdAt);
    // Due first; paused, retired and proposed cards have no due date that matters, so they go last.
    const rank = (c: LoadedCard) =>
      c.dto.status === "proposed" ? 3 : c.dto.retiredAt ? 2 : c.dto.status === "suspended" ? 1 : 0;
    return (
      rank(a) - rank(b) ||
      a.replayed.card.due.getTime() - b.replayed.card.due.getTime() ||
      a.dto.createdAt.localeCompare(b.dto.createdAt)
    );
  };
}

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

  /** Accepts proposals; what their concept's state means for them: see lectures/states.ts. */
  async function accept(ids: string[]) {
    const proposed = await db.card.findMany({
      where: { id: { in: ids }, status: "proposed", ...LIVE },
      select: { id: true },
    });
    const accepted = proposed.map((p) => p.id);
    await db.card.updateMany({ where: { id: { in: accepted } }, data: { status: "active", deviceId } });
    await coverFromSessions(ctx, accepted);
    await settleCards(ctx, accepted);
  }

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
    .get("/page", async (c) => {
      try {
        const query = pageQuery.parse(c.req.query());
        await retireExpired(ctx);
        const base = await loadCards(ctx, {
          status: { in: ["proposed", "active", "suspended"] },
          ...(query.moduleId ? { moduleId: query.moduleId } : {}),
        });
        const concepts = new Map<string, { id: string; name: string; count: number }>();
        const sessions = new Map<string, { id: string; title: string; count: number }>();
        for (const card of base) {
          const { conceptId, conceptName, sessionId, sessionTitle } = card.dto;
          if (conceptId) {
            const entry = concepts.get(conceptId) ?? { id: conceptId, name: conceptName ?? "", count: 0 };
            entry.count++;
            concepts.set(conceptId, entry);
          }
          if (sessionId) {
            const entry = sessions.get(sessionId) ?? { id: sessionId, title: sessionTitle ?? "", count: 0 };
            entry.count++;
            sessions.set(sessionId, entry);
          }
        }
        const needle = query.q ? fold(query.q) : "";
        const matching = base
          .filter(
            (card) =>
              (!query.conceptId || card.dto.conceptId === query.conceptId) &&
              (!query.sessionId || card.dto.sessionId === query.sessionId) &&
              matchesState(card, query.state) &&
              (!needle || fold(`${card.dto.front}\n${card.dto.back}`).includes(needle)),
          )
          .sort(compare(query.sort));
        return c.json<CardPage>({
          cards: matching.slice(query.offset, query.offset + query.limit).map((card) => card.dto),
          total: matching.length,
          all: base.length,
          facets: {
            concepts: [...concepts.values()].sort((a, b) => a.name.localeCompare(b.name)),
            sessions: [...sessions.values()].sort((a, b) => a.title.localeCompare(b.title)),
          },
        });
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/bulk", async (c) => {
      try {
        const body = bulkInput.parse(await c.req.json());
        const where = { id: { in: body.ids }, ...LIVE };
        switch (body.action) {
          case "accept":
            await accept(body.ids);
            break;
          case "delete":
            await db.card.updateMany({ where, data: { deletedAt: new Date(), deviceId } });
            break;
          case "resetSchedule":
            await db.card.updateMany({
              where: { ...where, status: { in: ["active", "suspended"] } },
              data: { scheduleResetAt: new Date(), deviceId },
            });
            break;
          case "setConcept": {
            await checkConcept(body.conceptId);
            const rows = await db.card.findMany({ where, select: { id: true, moduleId: true } });
            for (const row of rows) {
              await db.card.update({
                where: { id: row.id },
                data: {
                  conceptId: body.conceptId,
                  conceptContextId: await contextFor(row.moduleId, body.conceptId),
                  deviceId,
                },
              });
            }
            await settleCards(
              ctx,
              rows.map((row) => row.id),
            );
            break;
          }
          case "moveModule": {
            const module = await db.module.findFirst({ where: { id: body.moduleId, ...LIVE } });
            if (!module) throw new NotFound("module_not_found");
            const rows = await db.card.findMany({ where, select: { id: true, conceptId: true } });
            for (const row of rows) {
              await db.card.update({
                where: { id: row.id },
                data: {
                  moduleId: module.id,
                  conceptContextId: await contextFor(module.id, row.conceptId),
                  deviceId,
                },
              });
            }
            await settleCards(
              ctx,
              rows.map((row) => row.id),
            );
            break;
          }
        }
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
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
      const later = cards
        .filter((card) => card.replayed.card.due > now && card.replayed.card.due <= endOfDay(now))
        .sort((a, b) => a.replayed.card.due.getTime() - b.replayed.card.due.getTime());
      const dto = (card: LoadedCard) => reviewCardDto(card.dto, card.replayed.card, now);
      return c.json<ReviewQueue>({
        cards: due.map(dto),
        later: later.map(dto),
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
        await accept(ids);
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
        await settleCards(ctx, [created.id]);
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
        if (conceptId !== current.row.conceptId) await settleCards(ctx, [current.row.id]);
        return c.json<CardDto>((await card(current.row.id)).dto);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/accept", async (c) => {
      try {
        const current = await card(c.req.param("id"));
        if (current.row.status === "proposed") await accept([current.row.id]);
        else {
          await db.card.update({ where: { id: current.row.id }, data: { status: "active", deviceId } });
          await settleCards(ctx, [current.row.id]);
        }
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
        const rated = await card(current.row.id);
        return c.json<ReviewCard>(reviewCardDto(rated.dto, rated.replayed.card, new Date()));
      } catch (error) {
        return fail(c, error);
      }
    });
}
