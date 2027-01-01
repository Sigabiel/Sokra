/**
 * The research interview: a chat with a text model that finds out what the learner knows, wants and
 * how deep the module should go, and fills the research brief as it talks. It pushes back when the
 * scope is more than one module. The brief is changed only through the `update_brief` tool, so it is
 * structured and stored on the server after every turn.
 */
import type { InterviewChoice, InterviewMessage, ResearchBrief } from "@sokra/shared";
import { generateText, type ModelMessage, stepCountIs, tool } from "ai";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { type AiContext, chosenModel, withoutThinking } from "../ai/run.ts";
import { recordUsage } from "../ai/usage.ts";
import { historyMessages } from "../sessions/tutor.ts";
import { agentLanguage } from "../settings/store.ts";
import { type BriefPatch, briefComplete, briefPatch, mergeBrief } from "./brief.ts";

const MAX_STEPS = 5;

export const INTERVIEW_PROMPT = `You are Sokra's research interviewer. The learner wants a new study module on a topic nobody lectures them on. Before any research starts, you find out in a short conversation:
1. What they already know about the topic and around it (these become concepts they know, without flashcards).
2. What they want to be able to do afterwards (their goal).
3. How deep it should go: overview (what each part is for and how they fit together), working knowledge (how it works inside, enough to set it up and debug it) or formal (down to the specifications and the theory).
4. What the module covers, and what is left for later modules.

The learner has already seen this question: "What do you want to learn, what do you already know, and what do you want to be able to do afterwards?"

Rules:
- Ask one or two things at a time. Keep answers short: two to four sentences. No exclamation marks, no emojis.
- Call update_brief whenever you learn something for the brief, in the same turn. Lists replace the old list, so send the whole list.
- To ask for the depth, call offer_choices with kind "depth" (the three levels are shown as cards) and ask in one sentence.
- A module should be about 4 to 10 chapters at the chosen depth. When the learner wants more than that, call push_back with a short, direct reason (how big it would get, what makes sense first; the app already puts "That is more than one module." in front, so do not repeat it), propose a first module with offer_choices (kind "scope", the recommended option first, plus "keep everything" and "narrow it differently"), and put the rest into "later" as modules of their own. There is no graph of prerequisite modules: just name the later modules.
- Estimate the size with update_brief "chapters" once depth and scope are clear.
- You do not teach or research here and never state facts about the topic as settled: the research run finds the sources later.
- When topic, goal, depth and scope are set, say in one or two sentences that the brief next to the chat is complete, that the learner can still edit it, and that "Start research" begins the research in the background.`;

/** What a turn produced besides text: a pushback and choices, stored with the message. */
interface TurnExtras {
  pushback: string | null;
  choices: InterviewMessage["choices"];
}

export function interviewSystemPrompt(brief: ResearchBrief, language: { code: string; name: string } | null) {
  return [
    INTERVIEW_PROMPT,
    outputLanguage(language).replace("of the material", "of the learner"),
    `Research brief so far (JSON):\n${JSON.stringify(brief)}`,
  ].join("\n\n");
}

/** Runs one interview turn: the learner's text in, the answer and the updated brief out. */
export async function runInterviewTurn(
  ctx: AiContext,
  input: { brief: ResearchBrief; history: ModelMessage[]; abortSignal?: AbortSignal },
): Promise<{ text: string; brief: ResearchBrief; extras: TurnExtras; messages: ModelMessage[] }> {
  const spec = chosenModel(ctx, "chat");
  let brief = input.brief;
  const extras: TurnExtras = { pushback: null, choices: null };
  const tools = {
    update_brief: tool({
      description:
        "Updates the research brief shown next to the chat. Send only the fields that changed; lists replace the old list.",
      inputSchema: z.object({
        topic: z.string().optional().describe("Short module title, e.g. 'DevOps foundations'"),
        goal: z.string().optional().describe("What the learner wants to be able to do afterwards"),
        known: z.array(z.string()).optional().describe("Concept names the learner already knows"),
        depth: z.enum(["overview", "working", "formal"]).optional(),
        inScope: z.array(z.string()).optional().describe("Topics this module covers"),
        later: z.array(z.string()).optional().describe("Topics left for later modules of their own"),
        timePerWeek: z.string().optional().describe("Time the learner has, as they said it"),
        chapters: z.object({ min: z.number().int(), max: z.number().int() }).optional(),
      }),
      execute: async (patch) => {
        const parsed = briefPatch.safeParse(patch);
        if (!parsed.success) return "Invalid brief update; check the field types.";
        brief = mergeBrief(brief, parsed.data as BriefPatch);
        return { ok: true, complete: briefComplete(brief) };
      },
    }),
    offer_choices: tool({
      description:
        "Shows options the learner can click under your answer. kind 'depth' shows the three depth levels (options may be empty).",
      inputSchema: z.object({
        kind: z.enum(["depth", "scope", "other"]),
        options: z
          .array(
            z.object({
              label: z.string().min(1),
              note: z.string().optional(),
              recommended: z.boolean().optional(),
            }),
          )
          .max(5)
          .default([]),
      }),
      execute: async ({ kind, options }) => {
        const list: InterviewChoice[] = options.map((o) => ({
          label: o.label.slice(0, 120),
          note: o.note?.slice(0, 300) ?? null,
          recommended: o.recommended ?? false,
        }));
        extras.choices = { kind, options: list };
        return "Shown.";
      },
    }),
    push_back: tool({
      description:
        'Shows a highlighted note that the requested scope is too big for one module. Give only the reason: the note already starts with "That is more than one module."',
      inputSchema: z.object({ message: z.string().min(10) }),
      execute: async ({ message }) => {
        extras.pushback = message.slice(0, 1000);
        return "Shown.";
      },
    }),
  };

  const result = await generateText({
    model: ctx.model(spec),
    ...withoutThinking(spec),
    system: interviewSystemPrompt(brief, agentLanguage(ctx.settings.get())),
    messages: input.history,
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
    abortSignal: input.abortSignal,
  });
  await recordUsage(ctx, ctx.settings, ctx.prices, {
    spec,
    purpose: "research",
    inputTokens: result.totalUsage.inputTokens ?? 0,
    outputTokens: result.totalUsage.outputTokens ?? 0,
    audioSeconds: 0,
  });
  const text = result.steps
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join("\n\n");
  const messages = result.steps.flatMap((s) => s.response.messages);
  return { text, brief, extras, messages: dedupe(messages) };
}

function dedupe(messages: ModelMessage[]): ModelMessage[] {
  const seen = new Set<string>();
  return messages.filter((m) => {
    const key = JSON.stringify(m);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export { historyMessages };

export function interviewMessageDto(m: {
  id: string;
  role: string;
  text: string;
  parts: unknown;
  createdAt: Date;
}): InterviewMessage {
  const extras = (m.parts as Partial<TurnExtras> | null) ?? {};
  return {
    id: m.id,
    role: m.role === "user" ? "user" : "assistant",
    text: m.text,
    pushback: typeof extras.pushback === "string" ? extras.pushback : null,
    choices: extras.choices ?? null,
    createdAt: m.createdAt.toISOString(),
  };
}
