/**
 * The session's context: how much the tutor carries into the next answer, and compacting it. A text
 * model turns the conversation so far into what the learner understood, what is shaky and which
 * question is open; history.ts replays that instead of the earlier messages.
 */
import type { SessionContext } from "@sokra/shared";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { ProviderError } from "../ai/providers.ts";
import { type AiContext, generateFor } from "../ai/run.ts";
import { parseJsonObject } from "../ingest/structure.ts";
import { agentLanguage } from "../settings/store.ts";
import { budgetFor, rulesTokens, tokensPerChar, usageOf } from "./budget.ts";
import {
  compactedUpTo,
  compactionOf,
  earlierPrompt,
  type StoredCompaction,
  type StoredMessage,
  sessionHistory,
} from "./history.ts";
import { historyMessages, messageDto, sizeOf, tutorContext } from "./tutor.ts";

const LIVE = { deletedAt: null } as const;
/** Messages that stay word for word, so the conversation goes on where it was. */
const KEEP = 6;
/** Tokens of material that are worth replacing with a summary, which itself takes a few hundred. */
const MIN_GAIN = 2000;
/** Characters of conversation sent for the summary; the oldest part is cut first. */
const TRANSCRIPT_LIMIT = 120_000;
const MESSAGE_LIMIT = 8_000;
/** A voice turn is stored shortly before its usage is. */
const LOG_LAG_MS = 10 * 60 * 1000;

interface SessionRef {
  id: string;
  moduleId: string | null;
  outlineNodeId: string | null;
  kind: string;
  repeatTermId: string | null;
}
type Row = StoredMessage & { id: string; createdAt: Date };

export async function sessionContext(
  ctx: AiContext,
  session: SessionRef,
  messages: Row[],
): Promise<SessionContext> {
  const { model, modelLimit, budget } = budgetFor(ctx);
  const ratio = tokensPerChar(messages);
  const history = sessionHistory(messages);
  const parts = { material: 0, state: (history.earlier?.length ?? 0) * ratio, talk: 0, rules: 0 };
  for (const m of historyMessages(history.messages, Number.POSITIVE_INFINITY))
    parts[m.role === "tool" ? "material" : "talk"] += sizeOf(m) * ratio;
  if (session.moduleId)
    parts.rules = rulesTokens(
      ctx,
      await tutorContext(ctx, { ...session, moduleId: session.moduleId }),
      ratio,
    );
  for (const key of ["material", "state", "talk", "rules"] as const) parts[key] = Math.round(parts[key]);
  const used = parts.material + parts.state + parts.talk + parts.rules;

  const upTo = compactedUpTo(messages);
  const carrier = messages[upTo];
  const fresh = messages.length - 1 - upTo;
  // The last messages stay word for word, so a short session only gains by dropping what the tutor read.
  const worthIt = fresh > KEEP || (fresh >= 2 && parts.material >= Math.min(MIN_GAIN, budget / 20));
  const last = messages.findLast((m) => usageOf(m));
  const lastUsage = last ? usageOf(last) : null;
  return {
    used,
    budget,
    percent: Math.round((used / budget) * 100),
    parts,
    model: model ? model.slice(model.indexOf(":") + 1) : null,
    modelLimit,
    lastAnswer: lastUsage ? { input: lastUsage.input, output: lastUsage.output } : null,
    ...(await sessionCost(ctx, session.id, messages)),
    compactedAt: (carrier && compactionOf(carrier)?.at) ?? null,
    canCompact: summaryModel(ctx) !== null && worthIt,
  };
}

async function sessionCost(ctx: AiContext, sessionId: string, messages: Row[]) {
  const where = { sessionId };
  const [sum, first] = await Promise.all([
    ctx.db.usageLog.aggregate({ where, _sum: { costUsd: true } }),
    ctx.db.usageLog.findFirst({ where, orderBy: { at: "asc" }, select: { at: true } }),
  ]);
  const answered = messages.find((m) => m.role === "assistant");
  const older = first && answered && answered.createdAt.getTime() < first.at.getTime() - LOG_LAG_MS;
  return { costUsd: sum._sum.costUsd, costSince: older ? first.at.toISOString() : null };
}

/** The background model, else the chat model (which fake mode stands in for). */
function summaryModel(ctx: AiContext): "agent" | "chat" | null {
  const { models } = ctx.settings.get();
  return models.agent ? "agent" : models.chat || ctx.fallbackModel ? "chat" : null;
}

// ---------- Compacting ----------

export class NothingToCompact extends Error {}
/** The model answered, but not with a summary this app can read. */
export class CompactionFailed extends Error {}

export const COMPACT_PROMPT = `You condense a tutoring session so that the tutor can go on with it without the full conversation. What you leave out is forgotten, so keep what matters for teaching this learner.

Rules:
- "understood": what the learner has shown they understand, one short phrase each, at most 8. Only what they showed in their own answers, not what was merely explained to them.
- "shaky": what they got wrong, asked about more than once or were unsure about and have not cleared up since, at most 6.
- "open": the question or task that is open right now, in one sentence, or null. Usually the tutor's last question, if the learner has not answered it.
- "notes": for the tutor only, at most 150 words: what was explained but not checked yet, examples, numbers and notation in use, what the learner asked for (pace, style, goals), and which pages mattered.
- Carry over what still holds from "Summary so far", and drop what has been settled.
- Write for the learner: they read "understood", "shaky" and "open". Plain words, formulas as LaTeX between $…$.
- If the learner has shown nothing yet, leave the lists empty. Never invent progress.

Answer with JSON only:
{"understood":["…"],"shaky":["…"],"open":"…","notes":"…"}`;

const phrases = (max: number) =>
  z
    .array(z.string().trim())
    .nullish()
    .transform((items) =>
      (items ?? [])
        .filter(Boolean)
        .slice(0, max)
        .map((s) => s.slice(0, 400)),
    );
const answerSchema = z
  .object({
    understood: phrases(8),
    shaky: phrases(6),
    open: z
      .string()
      .trim()
      .nullish()
      .transform((s) => s?.slice(0, 600) || null),
    notes: z
      .string()
      .trim()
      .nullish()
      .transform((s) => s?.slice(0, 2000) ?? ""),
  })
  // An object without any of it is no summary: compacting to nothing would lose the session.
  .refine((s) => s.understood.length + s.shaky.length > 0 || s.open || s.notes);

/** The conversation as lines, with the pages the tutor used but not their text. */
function transcriptLines(messages: Row[]): string {
  const lines = messages.map((m) => {
    const used = messageDto({ ...m }).activity.flatMap((a) =>
      a.tool === "read_section"
        ? [`[read "${a.title}", ${a.documentTitle}, p. ${a.page}]`]
        : a.tool === "show_source"
          ? [`[showed ${a.source.documentTitle}, p. ${a.source.page}]`]
          : a.tool === "visualize"
            ? [`[visual: ${a.topic}]`]
            : [],
    );
    const text = m.text.length > MESSAGE_LIMIT ? `${m.text.slice(0, MESSAGE_LIMIT)} …` : m.text;
    return `${m.role === "user" ? "Learner" : "Tutor"}: ${[...used, text].join(" ")}`;
  });
  let size = 0;
  let start = lines.length;
  while (start > 0 && size + (lines[start - 1] ?? "").length <= TRANSCRIPT_LIMIT)
    size += (lines[--start] ?? "").length;
  return [...(start > 0 ? ["[… earlier part left out]"] : []), ...lines.slice(start)].join("\n\n");
}

/** How many of the last messages stay: about KEEP, starting with a message of the learner. */
function keepCount(messages: StoredMessage[]): number {
  const from = Math.max(0, messages.length - KEEP);
  const start = messages.findIndex((m, i) => i >= from && m.role === "user");
  return start < 0 ? 0 : messages.length - start;
}

/** One compaction per session at a time: a click while the automatic one runs gets the same result. */
const running = new Map<string, Promise<void>>();

export function compactSession(ctx: AiContext, session: SessionRef): Promise<void> {
  const current = running.get(session.id);
  if (current) return current;
  const run = compact(ctx, session).finally(() => running.delete(session.id));
  running.set(session.id, run);
  return run;
}

async function compact(ctx: AiContext, session: SessionRef) {
  const { db, deviceId } = ctx;
  const messages = await db.message.findMany({
    where: { sessionId: session.id, ...LIVE },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const before = await sessionContext(ctx, session, messages);
  const purpose = summaryModel(ctx);
  if (!purpose) throw new ProviderError("not_configured", "No model chosen for compacting");
  const carrier = messages.at(-1);
  if (!before.canCompact || !carrier) throw new NothingToCompact();

  const upTo = compactedUpTo(messages);
  const previous = messages[upTo] ? compactionOf(messages[upTo]) : null;
  const prompt = [
    COMPACT_PROMPT,
    outputLanguage(agentLanguage(ctx.settings.get())),
    ...(previous ? [`Summary so far:\n${earlierPrompt(previous)}`] : []),
    `Conversation${previous ? " since then" : ""}:\n\n${transcriptLines(messages.slice(upTo + 1))}`,
  ].join("\n\n");
  const ask = async () => {
    try {
      const { text } = await generateFor(ctx, purpose, purpose, { prompt, maxOutputTokens: 4000 });
      return answerSchema.safeParse(parseJsonObject(text)).data ?? null;
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      throw new CompactionFailed(error instanceof Error ? error.message.slice(0, 300) : String(error));
    }
  };
  const summary = (await ask()) ?? (await ask());
  if (!summary) throw new CompactionFailed("The model's answer could not be read as a summary");

  const compaction: StoredCompaction = {
    ...summary,
    keep: keepCount(messages),
    from: before.percent,
    to: 0,
    at: new Date().toISOString(),
  };
  const withIt = (parts: unknown) => ({ ...((parts as object | null) ?? {}), compaction });
  const after = await sessionContext(ctx, session, [
    ...messages.slice(0, -1),
    { ...carrier, parts: withIt(carrier.parts) },
  ]);
  compaction.to = after.percent;
  // Read again: a proposal in the message may have been answered meanwhile, or the message rewound.
  const now = await db.message.findFirst({ where: { id: carrier.id, ...LIVE } });
  if (!now) throw new NothingToCompact();
  await db.message.update({
    where: { id: carrier.id },
    data: { parts: JSON.parse(JSON.stringify(withIt(now.parts))), deviceId },
  });
}
