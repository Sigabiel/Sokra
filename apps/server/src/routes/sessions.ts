import type { ApiError, ChatStreamEvent, SessionDetail, SessionSummary } from "@sokra/shared";
import { type Context, Hono } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import {
  historyMessages,
  lastSource,
  messageDto,
  numberedOutline,
  runTutorTurn,
  subtree,
  tutorContext,
} from "../sessions/tutor.ts";

const LIVE = { deletedAt: null } as const;
const sessionInput = z.object({ moduleId: z.string(), outlineNodeId: z.string().nullish() });
const messageInput = z.object({ text: z.string().trim().min(1).max(20_000) });

class NotFound extends Error {}

function fail(c: Context, error: unknown) {
  if (error instanceof NotFound) return c.json<ApiError>({ error: error.message }, 404);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  throw error;
}

export function sessionRoutes(ctx: AiContext) {
  const { db, deviceId } = ctx;

  async function load(id: string) {
    const session = await db.session.findFirst({
      where: { id, ...LIVE },
      include: { module: true, _count: { select: { messages: { where: LIVE } } } },
    });
    if (!session) throw new NotFound("session_not_found");
    return session;
  }

  async function summary(s: Awaited<ReturnType<typeof load>>): Promise<SessionSummary> {
    const outline = s.moduleId ? await numberedOutline(ctx, s.moduleId) : [];
    const chapter = outline.find((l) => l.id === s.outlineNodeId);
    return {
      id: s.id,
      title: s.title,
      moduleId: s.moduleId,
      moduleName: s.module?.name ?? null,
      outlineNodeId: s.outlineNodeId,
      chapterLabel: chapter ? `${chapter.number} ${chapter.title}` : null,
      messageCount: s._count.messages,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  async function detail(id: string): Promise<SessionDetail> {
    const s = await load(id);
    const base = await summary(s);
    const outline = s.moduleId ? await numberedOutline(ctx, s.moduleId) : [];
    const path: string[] = [];
    const index = outline.findIndex((l) => l.id === s.outlineNodeId);
    if (index >= 0) {
      let depth = outline[index]?.depth ?? 0;
      path.unshift(`${outline[index]?.number} ${outline[index]?.title}`);
      for (let i = index - 1; i >= 0 && depth > 0; i--) {
        const line = outline[i];
        if (line && line.depth < depth) {
          path.unshift(`${line.number} ${line.title}`);
          depth = line.depth;
        }
      }
    }
    const nodeIds = subtree(outline, s.outlineNodeId);
    const terms = await db.moduleTerm.findMany({
      where: { outlineNodeId: { in: nodeIds }, ...LIVE },
      orderBy: { position: "asc" },
      select: { id: true, label: true, goal: true },
    });
    const messages = (
      await db.message.findMany({ where: { sessionId: s.id, ...LIVE }, orderBy: { createdAt: "asc" } })
    ).map(messageDto);
    return {
      ...base,
      breadcrumb: [s.module?.name ?? "", ...path].filter(Boolean),
      terms: terms.filter((t) => t.goal !== "reference").slice(0, 12),
      messages,
      source: lastSource(messages),
      available: ctx.settings.get().models.chat !== null,
    };
  }

  return new Hono()
    .get("/", async (c) => {
      const moduleId = c.req.query("moduleId");
      const sessions = await db.session.findMany({
        where: { ...LIVE, ...(moduleId ? { moduleId } : {}) },
        orderBy: { updatedAt: "desc" },
        take: 100,
        include: { module: true, _count: { select: { messages: { where: LIVE } } } },
      });
      return c.json<SessionSummary[]>(await Promise.all(sessions.map(summary)));
    })
    .post("/", async (c) => {
      try {
        const body = sessionInput.parse(await c.req.json());
        const module = await db.module.findFirst({ where: { id: body.moduleId, ...LIVE } });
        if (!module) throw new NotFound("module_not_found");
        let title = module.name;
        if (body.outlineNodeId) {
          const node = await db.moduleOutlineNode.findFirst({
            where: { id: body.outlineNodeId, moduleId: module.id, ...LIVE },
          });
          if (!node) throw new NotFound("outline_node_not_found");
          title = node.title;
        }
        const session = await db.session.create({
          data: { moduleId: module.id, outlineNodeId: body.outlineNodeId ?? null, title, deviceId },
        });
        return c.json<SessionDetail>(await detail(session.id), 201);
      } catch (error) {
        return fail(c, error);
      }
    })
    .get("/:id", async (c) => {
      try {
        return c.json<SessionDetail>(await detail(c.req.param("id")));
      } catch (error) {
        return fail(c, error);
      }
    })
    .delete("/:id", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        await db.session.update({ where: { id: s.id }, data: { deletedAt: new Date(), deviceId } });
        return c.body(null, 204);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/messages", async (c) => {
      let session: Awaited<ReturnType<typeof load>>;
      let text: string;
      try {
        session = await load(c.req.param("id"));
        text = messageInput.parse(await c.req.json()).text;
      } catch (error) {
        return fail(c, error);
      }
      if (!ctx.settings.get().models.chat) return c.json<ApiError>({ error: "no_chat_model" }, 400);
      if (!session.moduleId) return c.json<ApiError>({ error: "session_without_module" }, 400);
      const moduleId = session.moduleId;

      const earlier = await db.message.findMany({
        where: { sessionId: session.id, ...LIVE },
        orderBy: { createdAt: "asc" },
      });
      const current = lastSource(earlier.map(messageDto));
      const user = await db.message.create({
        data: { sessionId: session.id, role: "user", text, deviceId },
      });

      c.header("content-type", "application/x-ndjson; charset=utf-8");
      c.header("cache-control", "no-store");
      return stream(c, async (out) => {
        const emit = (event: ChatStreamEvent) => {
          void out.write(`${JSON.stringify(event)}\n`);
        };
        emit({ type: "user", message: messageDto(user) });
        try {
          const turn = await runTutorTurn(
            ctx,
            {
              context: await tutorContext(ctx, { moduleId, outlineNodeId: session.outlineNodeId }),
              history: historyMessages([...earlier, user]),
              current,
              abortSignal: c.req.raw.signal,
            },
            emit,
          );
          const saved = await db.message.create({
            data: {
              sessionId: session.id,
              role: "assistant",
              text: turn.text,
              parts: JSON.parse(JSON.stringify({ messages: turn.messages, activity: turn.activity })),
              deviceId,
            },
          });
          await db.session.update({ where: { id: session.id }, data: { updatedAt: new Date() } });
          emit({ type: "done", message: messageDto(saved) });
        } catch (error) {
          emit({
            type: "error",
            error: error instanceof Error ? error.message.slice(0, 500) : String(error),
          });
        }
      });
    });
}
