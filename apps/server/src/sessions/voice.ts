import type { ChatStreamEvent, SourceView, ToolActivity, VoiceToolSpec } from "@sokra/shared";
import type { Tool } from "ai";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { agentLanguage } from "../settings/store.ts";
import { sessionHistory } from "./history.ts";
import { createTutorTools, type tutorContext, tutorSystemPrompt } from "./tutor.ts";

type Context = Awaited<ReturnType<typeof tutorContext>>;

/** How many earlier messages the voice model hears as the conversation so far. */
const VOICE_HISTORY = 24;

export const VOICE_PROMPT = `You are now talking with the learner by voice. The conversation so far is below; continue it.
- Speak naturally and briefly: two to four sentences, then let the learner answer or ask a short question.
- Say formulas the way a lecturer would ("eta i times sine theta i"), never read LaTeX or symbols one by one.
- Open the page you talk about with show_source and mark the passage with highlight; they act at once.
- visualize takes a while: call it, keep talking, and refer to the visual once it appears.
- Use search_material and read_section before you rely on details of the material.`;

/** The voice model's system prompt: the tutor prompt, the voice rules and the transcript so far. */
export function voiceSystemPrompt(
  ctx: AiContext,
  context: Context,
  transcript: { role: string; text: string; parts: unknown }[],
): string {
  const { earlier, messages } = sessionHistory(transcript);
  const lines = messages
    .filter((m) => m.text)
    .slice(-VOICE_HISTORY)
    .map(
      (m) =>
        `${m.role === "user" ? "Learner" : "Tutor"}: ${m.text.length > 2000 ? `${m.text.slice(0, 2000)} …` : m.text}`,
    );
  return [
    tutorSystemPrompt({ ...context, earlier }, agentLanguage(ctx.settings.get())),
    VOICE_PROMPT,
    `Conversation so far:\n${lines.join("\n\n") || "(nothing yet: greet the learner in one sentence and ask where to start)"}`,
  ].join("\n\n");
}

function toolsFor(
  ctx: AiContext,
  context: Context,
  current: SourceView | null,
  recent: string[],
  emit: (e: ChatStreamEvent) => void,
  learnerAnswered = false,
) {
  return createTutorTools(ctx, { context, current, recent, learnerAnswered }, emit);
}

/** The tutor's tools as provider-neutral JSON Schema declarations for the voice model. */
export function voiceToolSpecs(ctx: AiContext, context: Context): VoiceToolSpec[] {
  const { tools } = toolsFor(ctx, context, null, [], () => {});
  return Object.entries(tools as Record<string, Tool>).map(([name, t]) => {
    const { $schema: _, ...parameters } = z.toJSONSchema(t.inputSchema as z.ZodType) as Record<
      string,
      unknown
    >;
    return {
      name,
      description: typeof t.description === "string" ? t.description : "",
      parameters,
      nonBlocking: name === "visualize",
    };
  });
}

export class UnknownTool extends Error {}

/**
 * Runs one tool call of the voice model with the same tools as a text turn. Visuals are awaited
 * here; the browser shows them as being drawn meanwhile.
 */
export async function runVoiceTool(
  ctx: AiContext,
  context: Context,
  call: {
    name: string;
    args: Record<string, unknown>;
    current: SourceView | null;
    recent: string[];
    /** Lectures: whether the learner has answered the tutor in the saved transcript. */
    learnerAnswered?: boolean;
  },
): Promise<{ output: unknown; activity: ToolActivity[] }> {
  const { tools, activity, drawing } = toolsFor(
    ctx,
    context,
    call.current,
    call.recent,
    () => {},
    call.learnerAnswered,
  );
  const chosen = (tools as Record<string, Tool>)[call.name];
  if (!chosen?.execute) throw new UnknownTool(call.name);
  const args = (chosen.inputSchema as z.ZodType).parse(call.args);
  let output: unknown = await chosen.execute(args, {
    toolCallId: call.name,
    messages: [],
    context: {},
  } as Parameters<NonNullable<Tool["execute"]>>[1]);
  await Promise.all(drawing);
  const drawn = activity.find((a) => a.tool === "visualize");
  if (drawn?.tool === "visualize") {
    output = drawn.visual
      ? `The visual "${drawn.visual.title}" is now shown next to the chat: ${drawn.visual.caption}`
      : "Drawing the visual failed. Explain without it.";
  }
  return { output, activity };
}
