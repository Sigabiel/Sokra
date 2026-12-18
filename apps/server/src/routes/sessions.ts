import type {
  ApiError,
  ChatStreamEvent,
  SessionDetail,
  SessionSummary,
  SourceView,
  VoiceSetup,
  VoiceToolResult,
} from "@sokra/shared";
import { type Context, Hono } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { ProviderError } from "../ai/providers.ts";
import type { AiContext } from "../ai/run.ts";
import { recordUsage } from "../ai/usage.ts";
import {
  historyMessages,
  lastSource,
  messageDto,
  numberedOutline,
  runTutorTurn,
  subtree,
  tutorContext,
} from "../sessions/tutor.ts";
import { runVoiceTool, UnknownTool, voiceSystemPrompt, voiceToolSpecs } from "../sessions/voice.ts";

const LIVE = { deletedAt: null } as const;
const sessionInput = z.object({ moduleId: z.string(), outlineNodeId: z.string().nullish() });
const messageInput = z.object({ text: z.string().trim().min(1).max(20_000) });
const rewindInput = z.object({ messageId: z.string(), keep: z.boolean() });
const forkInput = z.object({ upToMessageId: z.string().optional() });
const voiceToolInput = z.object({
  name: z.string().min(1).max(64),
  args: z.record(z.string(), z.unknown()),
  current: z.unknown().nullable(),
});
const voiceTurnsInput = z.object({
  turns: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(50_000),
        activity: z.array(z.unknown()).max(50),
      }),
    )
    .max(50),
  audioSeconds: z
    .number()
    .min(0)
    .max(4 * 3600),
});
const asideInput = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(20_000) }))
    .min(1)
    .max(40),
});

class NotFound extends Error {}

function fail(c: Context, error: unknown) {
  if (error instanceof NotFound) return c.json<ApiError>({ error: error.message }, 404);
  if (error instanceof z.ZodError) return c.json<ApiError>({ error: "invalid_request" }, 400);
  if (error instanceof UnknownTool) return c.json<ApiError>({ error: "unknown_tool" }, 400);
  if (error instanceof ProviderError)
    return c.json<ApiError & { message: string }>({ error: error.code, message: error.message }, 400);
  throw error;
}

export function sessionRoutes(ctx: AiContext) {
  const { db, deviceId } = ctx;

  async function load(id: string) {
    const session = await db.session.findFirst({
      where: { id, kind: "study", ...LIVE },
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
      forkedFromId: s.forkedFromId,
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
    const messages = (await transcript(s.id)).map(messageDto);
    return {
      ...base,
      breadcrumb: [s.module?.name ?? "", ...path].filter(Boolean),
      terms: terms.filter((t) => t.goal !== "reference").slice(0, 12),
      messages,
      source: lastSource(messages),
      available: ctx.settings.get().models.chat !== null,
      voiceAvailable: ctx.settings.get().models.voice !== null,
    };
  }

  async function transcript(sessionId: string) {
    return db.message.findMany({
      where: { sessionId, ...LIVE },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
  }

  /** Streams NDJSON events written by `run`; errors become an error event. */
  function ndjson(c: Context, run: (emit: (event: ChatStreamEvent) => void) => Promise<void>) {
    c.header("content-type", "application/x-ndjson; charset=utf-8");
    c.header("cache-control", "no-store");
    return stream(c, async (out) => {
      const emit = (event: ChatStreamEvent) => {
        void out.write(`${JSON.stringify(event)}\n`);
      };
      try {
        await run(emit);
      } catch (error) {
        emit({ type: "error", error: error instanceof Error ? error.message.slice(0, 500) : String(error) });
      }
    });
  }

  return new Hono()
    .get("/", async (c) => {
      const moduleId = c.req.query("moduleId");
      const sessions = await db.session.findMany({
        where: { ...LIVE, kind: "study", ...(moduleId ? { moduleId } : {}) },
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
    .post("/:id/fork", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        const body = forkInput.parse(await c.req.json().catch(() => ({})));
        let messages = await transcript(s.id);
        if (body.upToMessageId) {
          const index = messages.findIndex((m) => m.id === body.upToMessageId);
          if (index < 0) throw new NotFound("message_not_found");
          messages = messages.slice(0, index + 1);
        }
        const copy = await db.session.create({
          data: {
            moduleId: s.moduleId,
            outlineNodeId: s.outlineNodeId,
            title: s.title,
            summary: s.summary,
            forkedFromId: s.id,
            deviceId,
          },
        });
        for (const m of messages) {
          await db.message.create({
            data: {
              sessionId: copy.id,
              role: m.role,
              channel: m.channel,
              text: m.text,
              parts: m.parts ?? undefined,
              createdAt: m.createdAt,
              deviceId,
            },
          });
        }
        return c.json<SessionDetail>(await detail(copy.id), 201);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/rewind", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        const body = rewindInput.parse(await c.req.json());
        const messages = await transcript(s.id);
        const index = messages.findIndex((m) => m.id === body.messageId);
        if (index < 0) throw new NotFound("message_not_found");
        const drop = messages.slice(body.keep ? index + 1 : index).map((m) => m.id);
        await db.message.updateMany({
          where: { id: { in: drop } },
          data: { deletedAt: new Date(), deviceId },
        });
        return c.json<SessionDetail>(await detail(s.id));
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/aside", async (c) => {
      let session: Awaited<ReturnType<typeof load>>;
      let body: z.infer<typeof asideInput>;
      try {
        session = await load(c.req.param("id"));
        body = asideInput.parse(await c.req.json());
      } catch (error) {
        return fail(c, error);
      }
      if (!ctx.settings.get().models.chat) return c.json<ApiError>({ error: "no_chat_model" }, 400);
      if (!session.moduleId) return c.json<ApiError>({ error: "session_without_module" }, 400);
      const moduleId = session.moduleId;
      const main = await transcript(session.id);
      return ndjson(c, async (emit) => {
        const turn = await runTutorTurn(
          ctx,
          {
            context: await tutorContext(ctx, { moduleId, outlineNodeId: session.outlineNodeId }),
            history: body.messages.map((m) => ({ role: m.role, content: m.text })),
            current: null,
            abortSignal: c.req.raw.signal,
            aside: { transcript: main },
          },
          emit,
        );
        emit({
          type: "done",
          message: {
            id: "aside",
            role: "assistant",
            channel: "text",
            text: turn.text,
            activity: turn.activity,
            createdAt: new Date().toISOString(),
          },
        });
      });
    })
    .post("/:id/voice", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        const spec = ctx.settings.get().models.voice;
        if (!spec) return c.json<ApiError>({ error: "no_voice_model" }, 400);
        if (!s.moduleId) return c.json<ApiError>({ error: "session_without_module" }, 400);
        const context = await tutorContext(ctx, { moduleId: s.moduleId, outlineNodeId: s.outlineNodeId });
        const live = await ctx.liveToken(ctx.settings, spec);
        return c.json<VoiceSetup>({
          ...live,
          systemPrompt: voiceSystemPrompt(ctx, context, await transcript(s.id)),
          tools: voiceToolSpecs(ctx, context),
        });
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/voice/tool", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        if (!s.moduleId) return c.json<ApiError>({ error: "session_without_module" }, 400);
        const body = voiceToolInput.parse(await c.req.json());
        const context = await tutorContext(ctx, { moduleId: s.moduleId, outlineNodeId: s.outlineNodeId });
        const messages = await transcript(s.id);
        const result = await runVoiceTool(ctx, context, {
          name: body.name,
          args: body.args,
          current: (body.current as SourceView | null) ?? null,
          recent: messages
            .slice(-6)
            .map((m) => `${m.role === "user" ? "Learner" : "Tutor"}: ${m.text.slice(0, 800)}`),
        });
        return c.json<VoiceToolResult>(result);
      } catch (error) {
        return fail(c, error);
      }
    })
    .post("/:id/voice/turns", async (c) => {
      try {
        const s = await load(c.req.param("id"));
        const body = voiceTurnsInput.parse(await c.req.json());
        const spec = ctx.settings.get().models.voice;
        for (const turn of body.turns) {
          const text = turn.text.trim();
          if (!text && turn.activity.length === 0) continue;
          await db.message.create({
            data: {
              sessionId: s.id,
              role: turn.role,
              channel: "voice",
              text,
              parts:
                turn.role === "assistant"
                  ? JSON.parse(JSON.stringify({ activity: turn.activity }))
                  : undefined,
              deviceId,
            },
          });
        }
        if (spec && body.audioSeconds > 0) {
          await recordUsage(ctx, ctx.settings, ctx.prices, {
            spec,
            purpose: "voice",
            inputTokens: 0,
            outputTokens: 0,
            audioSeconds: Math.round(body.audioSeconds),
          });
        }
        await db.session.update({ where: { id: s.id }, data: { updatedAt: new Date() } });
        return c.json<SessionDetail>(await detail(s.id));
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

      const earlier = await transcript(session.id);
      const current = lastSource(earlier.map(messageDto));
      const user = await db.message.create({
        data: { sessionId: session.id, role: "user", text, deviceId },
      });

      return ndjson(c, async (emit) => {
        emit({ type: "user", message: messageDto(user) });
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
      });
    });
}
