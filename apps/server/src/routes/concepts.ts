import type {
  ApiError,
  ConceptDetail,
  ConceptGraph,
  ConceptListItem,
  ConceptMatchState,
} from "@sokra/shared";
import { RELATION_TYPES } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { refreshDefinitionCards } from "../cards/definitions.ts";
import { ConceptMatcher, UnreadableMatches } from "../concepts/match.ts";
import {
  addRelation,
  ConceptNotFound,
  conceptDetail,
  conceptGraph,
  InvalidConceptChange,
  listConcepts,
  mergeConcepts,
  splitConcept,
  stringList,
} from "../concepts/store.ts";
import { WebError } from "../web/ollama.ts";
import { bestSection, saveWebPage } from "../web/save.ts";
import { webFailure } from "./documents.ts";

const LIVE = { deletedAt: null } as const;

const updateInput = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  shortDefinition: z.string().trim().max(2000).optional(),
  aliases: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
});
const relationInput = z.object({ toId: z.string(), type: z.enum(RELATION_TYPES) });
const mergeInput = z.object({ otherId: z.string(), keepName: z.enum(["this", "other"]) });
const splitInput = z.object({ moduleId: z.string() });
const sourceInput = z
  .object({
    moduleId: z.string(),
    sectionId: z.string().optional(),
    url: z.string().trim().min(4).max(2000).optional(),
  })
  .refine((b) => Boolean(b.sectionId) !== Boolean(b.url));
const decisionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("merge"), keep: z.enum(["a", "b"]) }),
  z.object({
    action: z.literal("link"),
    type: z.enum(["prerequisite", "is_a", "related"]),
    reversed: z.boolean().optional(),
  }),
  z.object({ action: z.literal("reject") }),
]);

function fail(c: Context, error: unknown) {
  if (error instanceof ConceptNotFound) return c.json<ApiError>({ error: error.message }, 404);
  if (error instanceof InvalidConceptChange) return c.json<ApiError>({ error: error.message }, 400);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  if (error instanceof UnreadableMatches)
    return c.json<ApiError & { message: string }>(
      { error: "unreadable_answer", message: error.message },
      502,
    );
  throw error;
}

export function conceptRoutes(ctx: AiContext, matcher = new ConceptMatcher(ctx)) {
  const { db, deviceId } = ctx;
  return new Hono()
    .get("/", async (c) =>
      c.json<ConceptListItem[]>(
        await listConcepts(ctx, { q: c.req.query("q"), moduleId: c.req.query("moduleId") }),
      ),
    )
    .get("/graph", async (c) => c.json<ConceptGraph>(await conceptGraph(ctx)))
    .get("/matches", async (c) => c.json<ConceptMatchState>(await matcher.get()))
    .post("/matches/check", async (c) => {
      if (!matcher.purpose()) return c.json<ApiError>({ error: "no_text_model" }, 400);
      matcher.start();
      return c.json<ConceptMatchState>(await matcher.get(), 202);
    })
    .post("/matches/:id/decide", async (c) => {
      try {
        await matcher.decide(c.req.param("id"), decisionInput.parse(await c.req.json()));
        return c.json<ConceptMatchState>(await matcher.get());
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/:id", async (c) => {
      try {
        // A merged concept forwards to the one it was merged into, so old links keep working.
        const row = await db.concept.findUnique({ where: { id: c.req.param("id") } });
        let id = row?.id ?? "";
        if (row?.mergedIntoId) id = row.mergedIntoId;
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .patch("/:id", async (c) => {
      try {
        const id = c.req.param("id");
        const body = updateInput.parse(await c.req.json());
        const current = await db.concept.findFirst({ where: { id, ...LIVE } });
        if (!current) throw new ConceptNotFound();
        await db.concept.update({
          where: { id },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.shortDefinition !== undefined ? { shortDefinition: body.shortDefinition } : {}),
            ...(body.aliases !== undefined ? { aliases: [...new Set(body.aliases)] } : {}),
            deviceId,
          },
        });
        await refreshDefinitionCards(db, deviceId, id, current, {
          name: body.name ?? current.name,
          shortDefinition: body.shortDefinition ?? current.shortDefinition,
        });
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/sources", async (c) => {
      try {
        const id = c.req.param("id");
        const body = sourceInput.parse(await c.req.json());
        const concept = await db.concept.findFirst({ where: { id, ...LIVE } });
        const context = await db.conceptContext.findFirst({
          where: { conceptId: id, moduleId: body.moduleId, ...LIVE },
        });
        if (!concept || !context) throw new ConceptNotFound();
        let sectionId = body.sectionId ?? null;
        if (sectionId) {
          const section = await db.section.findFirst({
            where: { id: sectionId, document: { moduleId: body.moduleId, ...LIVE } },
          });
          if (!section) return c.json<ApiError>({ error: "section_not_found" }, 404);
        } else {
          const { document } = await saveWebPage(ctx, { moduleId: body.moduleId, url: body.url ?? "" });
          sectionId = await bestSection(ctx, document.id, [concept.name, ...stringList(concept.aliases)]);
        }
        if (!sectionId) throw new WebError("not_readable", "No part of the page to cite");
        const sources = stringList(context.sourceSectionIds);
        if (!sources.includes(sectionId)) {
          await db.conceptContext.update({
            where: { id: context.id },
            data: { sourceSectionIds: [...sources, sectionId], deviceId },
          });
        }
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        if (error instanceof WebError) return webFailure(c, error);
        return fail(c, error);
      }
    })
    .delete("/:id/sources/:sectionId", async (c) => {
      try {
        const id = c.req.param("id");
        const moduleId = c.req.query("moduleId") ?? "";
        const context = await db.conceptContext.findFirst({ where: { conceptId: id, moduleId, ...LIVE } });
        if (!context) throw new ConceptNotFound();
        await db.conceptContext.update({
          where: { id: context.id },
          data: {
            sourceSectionIds: stringList(context.sourceSectionIds).filter(
              (s) => s !== c.req.param("sectionId"),
            ),
            deviceId,
          },
        });
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/relations", async (c) => {
      try {
        const id = c.req.param("id");
        const body = relationInput.parse(await c.req.json());
        await addRelation(ctx, id, body.toId, body.type);
        return c.json<ConceptDetail>(await conceptDetail(ctx, id), 201);
      } catch (error) {
        return fail(c, error);
      }
    })
    .delete("/:id/relations/:relationId", async (c) => {
      try {
        const id = c.req.param("id");
        const relation = await db.conceptRelation.findFirst({
          where: { id: c.req.param("relationId"), OR: [{ fromId: id }, { toId: id }], ...LIVE },
        });
        if (!relation) throw new ConceptNotFound();
        await db.conceptRelation.update({
          where: { id: relation.id },
          data: { deletedAt: new Date(), deviceId },
        });
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/merge", async (c) => {
      try {
        const id = c.req.param("id");
        const body = mergeInput.parse(await c.req.json());
        await mergeConcepts(ctx, id, body.otherId, body.keepName);
        return c.json<ConceptDetail>(await conceptDetail(ctx, id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/split", async (c) => {
      try {
        const body = splitInput.parse(await c.req.json());
        const created = await splitConcept(ctx, c.req.param("id"), body.moduleId);
        return c.json<ConceptDetail>(await conceptDetail(ctx, created), 201);
      } catch (error) {
        return fail(c, error);
      }
    });
}
