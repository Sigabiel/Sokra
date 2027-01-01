/**
 * What the tutor still carries of a session. A compaction is stored on the message it follows
 * (`parts.compaction`), so rewinding behind it undoes it, a fork takes it along and it syncs like any
 * message. From then on the model gets its summary, the last messages before it as plain text (what
 * the tutor read is left out, it can read it again) and everything after it in full.
 */
import type { SessionCompaction } from "@sokra/shared";
import type { ModelMessage } from "ai";
import type { AiContext } from "../ai/run.ts";
import { budgetFor, rulesTokens, tokensPerChar } from "./budget.ts";
import { historyMessages, sizeOf, type tutorContext } from "./tutor.ts";

export interface StoredMessage {
  role: string;
  text: string;
  parts: unknown;
}

export interface StoredCompaction extends SessionCompaction {
  /** For the tutor only: examples, notation and agreements worth keeping. */
  notes: string;
  /** Messages up to and including the one it is stored on that stay word for word. */
  keep: number;
}

export const compactionOf = (m: StoredMessage) =>
  (m.parts as { compaction?: StoredCompaction } | null)?.compaction ?? null;

/** Index of the message the newest compaction follows, or -1. */
export const compactedUpTo = (messages: StoredMessage[]) =>
  messages.findLastIndex((m) => compactionOf(m) !== null);

/** The summary as the tutor reads it. */
export function earlierPrompt(c: Pick<StoredCompaction, "understood" | "shaky" | "open" | "notes">): string {
  const list = (items: string[]) => (items.length ? items.map((i) => `- ${i}`).join("\n") : "- (none)");
  return [
    "Earlier part of this session, summarised (the learner sees this summary too; if they correct it, they are right). Material you read before is not in front of you any more: read a section again before relying on its details.",
    `Understood:\n${list(c.understood)}`,
    `Still shaky:\n${list(c.shaky)}`,
    `Open question: ${c.open || "(none)"}`,
    ...(c.notes ? [`Notes: ${c.notes}`] : []),
  ].join("\n");
}

export function sessionHistory<T extends StoredMessage>(
  messages: T[],
): { earlier: string | null; messages: StoredMessage[] } {
  const at = compactedUpTo(messages);
  const carrier = messages[at];
  const compaction = carrier ? compactionOf(carrier) : null;
  if (!compaction) return { earlier: null, messages };
  const kept = messages.slice(Math.max(0, at + 1 - compaction.keep), at + 1);
  return {
    earlier: earlierPrompt(compaction),
    messages: [...kept.map(({ role, text }) => ({ role, text, parts: null })), ...messages.slice(at + 1)],
  };
}

/**
 * The messages to send. Compacting keeps them within the budget; this is the safety net for a session
 * that is far past it (compaction failed, or the session is older than compaction): the oldest
 * messages are left out, never the newest one.
 */
export function replayed(
  ctx: AiContext,
  context: Awaited<ReturnType<typeof tutorContext>>,
  messages: StoredMessage[],
): ModelMessage[] {
  const { budget, modelLimit } = budgetFor(ctx);
  const ratio = tokensPerChar(messages);
  const ceiling = Math.min(budget * 2, modelLimit ? modelLimit * 0.85 : Number.POSITIVE_INFINITY);
  let room = ceiling - rulesTokens(ctx, context, ratio);
  let start = messages.length;
  while (start > 0) {
    const message = messages[start - 1] as StoredMessage;
    const size = message.role === "user" ? message.text.length : storedSize(message);
    room -= size * ratio;
    if (room < 0 && start < messages.length) break;
    start--;
  }
  return historyMessages(messages.slice(start), Number.POSITIVE_INFINITY);
}

/** An assistant turn's size as it is replayed; on its own it would be dropped, so a question leads it. */
const storedSize = (m: StoredMessage) =>
  historyMessages([{ role: "user", text: "", parts: null }, m]).reduce((sum, x) => sum + sizeOf(x), 0);
