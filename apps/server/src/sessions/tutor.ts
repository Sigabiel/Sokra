/**
 * The tutor of a text session: system prompt from the module outline, the chapter's terms and
 * material, and tools to search the material, read a section and put a page in front of the learner.
 * Answers stream back as events; the transcript (with tool calls, so the model sees them next turn)
 * is stored per message.
 */
import type {
  ChatMessageDto,
  ChatStreamEvent,
  LearningGoal,
  SessionCompaction,
  SourceView,
  ToolActivity,
} from "@sokra/shared";
import { type ModelMessage, stepCountIs, streamText, type Tool, tool } from "ai";
import { z } from "zod";
import { outputLanguage } from "../ai/language.ts";
import { type AiContext, chosenModel } from "../ai/run.ts";
import { recordUsage } from "../ai/usage.ts";
import { HIT_END, HIT_START } from "../ingest/search.ts";
import { type LectureContext, lectureContext, lecturePrompt, lectureTools } from "../lectures/lecture.ts";
import { hybridSearch } from "../semantic/hybrid.ts";
import { agentLanguage } from "../settings/store.ts";
import { generateVisual, visualPurpose } from "./visuals.ts";

const LIVE = { deletedAt: null } as const;
/** Messages replayed by default (the research interview); sessions pass their own, see history.ts. */
const HISTORY = 40;
const READ_LIMIT = 8000;
const MAX_STEPS = 8;
const ASIDE_HISTORY = 16;

export interface OutlineLine {
  id: string;
  number: string;
  title: string;
  depth: number;
}

/** The module outline flattened with numbers ("2.1"), in order. */
export async function numberedOutline(ctx: AiContext, moduleId: string): Promise<OutlineLine[]> {
  const nodes = await ctx.db.moduleOutlineNode.findMany({
    where: { moduleId, ...LIVE },
    orderBy: { position: "asc" },
  });
  const lines: OutlineLine[] = [];
  const walk = (parentId: string | null, prefix: string, depth: number) => {
    nodes
      .filter((n) => n.parentId === parentId)
      .forEach((n, i) => {
        const number = prefix ? `${prefix}.${i + 1}` : String(i + 1);
        lines.push({ id: n.id, number, title: n.title, depth });
        walk(n.id, number, depth + 1);
      });
  };
  walk(null, "", 0);
  return lines;
}

/** A node and everything below it. */
export function subtree(outline: OutlineLine[], nodeId: string | null): string[] {
  if (!nodeId) return outline.map((l) => l.id);
  const start = outline.findIndex((l) => l.id === nodeId);
  const root = outline[start];
  if (!root) return [];
  const ids = [root.id];
  for (const line of outline.slice(start + 1)) {
    if (line.depth <= root.depth) break;
    ids.push(line.id);
  }
  return ids;
}

const GOAL_NOTE: Record<LearningGoal, string> = {
  long_term: "keep long term",
  until_exam: "until the exam",
  reference: "look-up only",
};

export const TUTOR_PROMPT = `You are Sokra, a patient tutor for one university course. The learner works through the chapter below with you, in writing.

How you teach:
- Explain in small steps and check understanding with a short question before moving on. Let the learner try first when a step can be worked out.
- Stay close to the course material: its notation, its definitions, its examples. Say where something is (document and page).
- Before explaining a topic from the material, open the page with show_source so the learner sees it. While you discuss a specific formula or sentence, mark it with highlight, quoting it word for word as it is on the page.
- Use search_material to find where something is explained and read_section to read it before you rely on details. Never invent page numbers.
- Keep answers short: a few sentences or a short list, formulas as LaTeX ($…$ inline, $$…$$ on their own line; never \\(…\\) or \\[…\\]).
- When a picture would make an idea click (a plot to play with, a geometric setup, a process step by step), call visualize once with a precise description of what to draw. It is drawn next to the chat while you keep explaining; refer to it, but do not describe it in full. At most one visual per answer, and none for things the material already shows well.
- The learner's screen: pages you open and visuals appear in a panel beside the chat (on a computer to the left of the chat, on a phone in a tab of their own). Refer to them as "the source" or "the visual", never as "on the right" or "above".
- Look-up-only terms need no drilling; terms kept long term or until the exam deserve practice questions.`;

interface TutorContext {
  moduleId: string;
  moduleName: string;
  outline: OutlineLine[];
  chapterId: string | null;
  terms: { label: string; goal: LearningGoal | null; definition: string | null }[];
  sections: { id: string; title: string; documentTitle: string; page: number }[];
  /** Set for lectures: the concepts to teach and unlock. */
  lecture?: LectureContext | null;
  /** What is left of the part of the session that was compacted. */
  earlier?: string | null;
}

export function tutorSystemPrompt(c: TutorContext, language: { code: string; name: string } | null): string {
  const chapter = c.outline.find((l) => l.id === c.chapterId);
  const outline = c.outline
    .map(
      (l) =>
        `${"  ".repeat(l.depth)}${l.number} ${l.title}${l.id === c.chapterId ? "   <- current chapter" : ""}`,
    )
    .join("\n");
  const terms = c.terms.length
    ? c.terms
        .map(
          (t) =>
            `- ${t.label} (${t.goal ? GOAL_NOTE[t.goal] : "no goal yet"})${t.definition ? `: ${t.definition}` : ""}`,
        )
        .join("\n")
    : "(none yet)";
  const sections = c.sections.length
    ? c.sections.map((s) => `- [${s.id}] ${s.title} (${s.documentTitle}, p. ${s.page})`).join("\n")
    : "(no material linked; use search_material)";
  return [
    TUTOR_PROMPT,
    outputLanguage(language),
    `Course: ${c.moduleName}`,
    chapter ? `Current chapter: ${chapter.number} ${chapter.title}` : "Current chapter: the whole course",
    `Course outline:\n${outline || "(empty)"}`,
    `Terms of this chapter:\n${terms}`,
    `Material of this chapter, as [section id] title (document, page):\n${sections}`,
    ...(c.lecture ? [lecturePrompt(c.lecture)] : []),
    ...(c.earlier ? [c.earlier] : []),
  ].join("\n\n");
}

/** Loads what the prompt needs for a session. */
export async function tutorContext(
  ctx: AiContext,
  session: {
    moduleId: string;
    outlineNodeId: string | null;
    id?: string;
    kind?: string;
    repeatTermId?: string | null;
  },
) {
  const { db } = ctx;
  const module = await db.module.findFirstOrThrow({ where: { id: session.moduleId } });
  const outline = await numberedOutline(ctx, session.moduleId);
  const nodeIds = subtree(outline, session.outlineNodeId);
  const terms = await db.moduleTerm.findMany({
    where: { outlineNodeId: { in: nodeIds }, ...LIVE },
    orderBy: { position: "asc" },
    include: {
      concept: { select: { shortDefinition: true, contexts: { where: { moduleId: module.id, ...LIVE } } } },
    },
  });
  const sections = await db.section.findMany({
    where: {
      outlineNodeId: { in: nodeIds },
      role: "content",
      parentId: null,
      document: { moduleId: module.id, ...LIVE },
    },
    orderBy: [{ documentId: "asc" }, { position: "asc" }],
    take: 80,
    include: { document: { select: { title: true } } },
  });
  const context: TutorContext = {
    moduleId: module.id,
    moduleName: module.name,
    outline,
    chapterId: session.outlineNodeId,
    terms: terms.map((t) => ({
      label: t.label,
      goal: t.goal,
      definition: t.concept?.contexts[0]?.definitionInContext || t.concept?.shortDefinition || null,
    })),
    sections: sections.map((s) => ({
      id: s.id,
      title: s.title,
      documentTitle: s.document.title,
      page: s.pageStart,
    })),
    lecture:
      session.kind === "lecture" && session.id
        ? await lectureContext(
            ctx,
            { id: session.id, moduleId: module.id, repeatTermId: session.repeatTermId ?? null },
            nodeIds,
          )
        : null,
  };
  return context;
}

/**
 * Claude signs its thinking together with everything before it (system prompt, tools, messages) and
 * rejects a request that sends thinking back after any of that changed. Between turns it does change:
 * the oldest messages drop out, and the system prompt follows the concept states. So thinking of
 * earlier turns is left out; within a turn the AI SDK still sends it with the tool results. Other
 * providers keep theirs: OpenAI needs its reasoning items next to the tool calls they led to.
 */
function withoutClaudeThinking(messages: ModelMessage[]): ModelMessage[] {
  return messages.flatMap((m) => {
    if (m.role !== "assistant" || typeof m.content === "string") return [m];
    const content = m.content.filter((p) => !(p.type === "reasoning" && p.providerOptions?.anthropic));
    return content.length > 0 ? [{ ...m, content }] : [];
  });
}

/** Turns stored messages into model messages: assistant turns replay their tool calls and results. */
export function historyMessages(
  messages: { role: string; text: string; parts: unknown }[],
  limit = HISTORY,
): ModelMessage[] {
  const result: ModelMessage[] = [];
  for (const m of messages.slice(-limit)) {
    if (m.role === "user") {
      result.push({ role: "user", content: m.text });
      continue;
    }
    const stored = (m.parts as { messages?: ModelMessage[] } | null)?.messages;
    if (Array.isArray(stored) && stored.length > 0) result.push(...withoutClaudeThinking(stored));
    else if (m.text) result.push({ role: "assistant", content: m.text });
  }
  // A transcript cut in the middle must not start with tool results whose calls were left out.
  while (result[0] && result[0].role !== "user") result.shift();
  return result;
}

/**
 * The tutor's tools, shared by text turns and voice sessions. Activity is reported through `emit`
 * as it happens; visuals are drawn in the background and collected in `drawing`.
 */
export function createTutorTools(
  ctx: AiContext,
  input: {
    context: TutorContext;
    current: SourceView | null;
    /** The last lines of the conversation, for the visual model. */
    recent: string[];
    abortSignal?: AbortSignal;
    /** Lectures: whether the newest learner message answers the tutor (unlocking needs that). */
    learnerAnswered?: boolean;
  },
  emit: (event: ChatStreamEvent) => void,
) {
  const { db } = ctx;
  const activity: ToolActivity[] = [];
  let current = input.current;
  // Tools run one after another in the order the model called them: a highlight must see the page
  // that a show_source in the same step opens.
  let chain: Promise<unknown> = Promise.resolve();
  const inOrder =
    <A, R>(fn: (args: A) => Promise<R>) =>
    (args: A): Promise<R> => {
      const run = chain.then(() => fn(args));
      chain = run.catch(() => {});
      return run;
    };
  const note = (a: ToolActivity) => {
    activity.push(a);
    emit({ type: "activity", activity: a });
    return activity.length - 1;
  };
  // Visuals are drawn while the tutor keeps talking; the turn waits for them before it ends.
  const drawing: Promise<void>[] = [];
  const canDraw = visualPurpose(ctx) !== null;
  const recent = () => input.recent;
  const chapter = input.context.outline.find((l) => l.id === input.context.chapterId);

  const sourceFor = async (
    documentId: string,
    page: number,
    quote: string | null,
  ): Promise<SourceView | null> => {
    const doc = await db.document.findFirst({
      where: { id: documentId, moduleId: input.context.moduleId, ...LIVE },
    });
    if (!doc) return null;
    const clamped = Math.min(Math.max(1, Math.round(page)), doc.pageCount ?? page);
    return {
      documentId: doc.id,
      documentTitle: doc.title,
      page: clamped,
      pageCount: doc.pageCount,
      quote,
      ...(doc.url ? { url: doc.url } : {}),
    };
  };

  const allTools = {
    search_material: tool({
      description:
        "Search over the course material (all documents of this course), by words and, when available, by meaning (also across languages). Returns sections with page and a snippet.",
      inputSchema: z.object({
        query: z.string().min(1).describe("Words to look for, in the language of the material"),
      }),
      execute: inOrder(async ({ query }) => {
        const rows = await hybridSearch(ctx, ctx.semantic, query, {
          moduleId: input.context.moduleId,
          limit: 40,
        });
        const sections = await db.section.findMany({
          where: {
            id: { in: rows.map((r) => r.sectionId) },
            document: { moduleId: input.context.moduleId, ...LIVE },
          },
          include: { document: { select: { title: true } } },
        });
        const byId = new Map(sections.map((s) => [s.id, s]));
        const hits = rows
          .map((r) => {
            const s = byId.get(r.sectionId);
            return s
              ? {
                  section_id: s.id,
                  title: s.title,
                  document: s.document.title,
                  document_id: s.documentId,
                  page: s.pageStart,
                  snippet: r.snippet.split(HIT_START).join("").split(HIT_END).join(""),
                }
              : null;
          })
          .filter((h) => h !== null)
          .slice(0, 6);
        note({ tool: "search_material", query, hits: hits.length });
        return hits.length ? hits : "Nothing found. Try other or fewer words.";
      }),
    }),
    read_section: tool({
      description: "Reads the text of a section of the material (with formulas as LaTeX where available).",
      inputSchema: z.object({ section_id: z.string() }),
      execute: inOrder(async ({ section_id }) => {
        const s = await db.section.findFirst({
          where: { id: section_id, document: { moduleId: input.context.moduleId, ...LIVE } },
          include: { document: { select: { title: true } }, children: { orderBy: { position: "asc" } } },
        });
        if (!s) return "No such section in this course.";
        const text = [s.text, ...s.children.map((c) => `## ${c.title} (p. ${c.pageStart})\n${c.text}`)]
          .filter(Boolean)
          .join("\n\n");
        note({ tool: "read_section", title: s.title, documentTitle: s.document.title, page: s.pageStart });
        return {
          title: s.title,
          document: s.document.title,
          document_id: s.documentId,
          pages: s.pageStart === s.pageEnd ? `${s.pageStart}` : `${s.pageStart}-${s.pageEnd}`,
          text: text.length > READ_LIMIT ? `${text.slice(0, READ_LIMIT)} …` : text,
        };
      }),
    }),
    show_source: tool({
      description:
        "Opens a page of the material next to the chat. Give a section_id (opens its first page) or a document_id and page. Optionally a quote to highlight, copied word for word from the page.",
      inputSchema: z.object({
        section_id: z.string().optional(),
        document_id: z.string().optional(),
        page: z.number().int().optional(),
        quote: z.string().optional(),
      }),
      execute: inOrder(async ({ section_id, document_id, page, quote }) => {
        let shown: SourceView | null = null;
        if (section_id) {
          const s = await db.section.findFirst({ where: { id: section_id } });
          if (s) shown = await sourceFor(s.documentId, page ?? s.pageStart, quote ?? null);
        } else if (document_id) {
          shown = await sourceFor(document_id, page ?? 1, quote ?? null);
        }
        if (!shown) return "Not found. Use a section_id from the material list or from search_material.";
        current = shown;
        note({ tool: "show_source", source: shown });
        return `Showing ${shown.documentTitle}, page ${shown.page}.`;
      }),
    }),
    highlight: tool({
      description:
        "Highlights a passage on the page currently shown. Quote it word for word as it is on the page (a sentence or a formula's surrounding words).",
      inputSchema: z.object({ quote: z.string().min(3) }),
      execute: inOrder(async ({ quote }) => {
        if (!current) return "No page is shown. Call show_source first.";
        current = { ...current, quote };
        note({ tool: "highlight", source: current });
        return "Highlighted.";
      }),
    }),
  };

  const visualize = tool({
    description:
      "Has an interactive visual drawn next to the chat (a plot with a slider, a diagram, a geometric construction, a process to step through). Returns at once; the visual appears when it is ready.",
    inputSchema: z.object({
      topic: z.string().min(2).describe("Short topic, e.g. 'Snell's law at a glass-air interface'"),
      description: z
        .string()
        .min(10)
        .describe(
          "What exactly to draw and what the learner should be able to change, with the course's notation",
        ),
    }),
    execute: async ({ topic, description }) => {
      const index = note({ tool: "visualize", topic, visual: null });
      drawing.push(
        generateVisual(
          ctx,
          {
            topic,
            description,
            course: input.context.moduleName,
            chapter: chapter ? `${chapter.number} ${chapter.title}` : null,
            recent: recent(),
          },
          input.abortSignal,
        )
          .then((visual) => ({ tool: "visualize" as const, topic, visual }))
          .catch((error: unknown) => {
            console.warn(`[visualize] ${topic}: ${String(error).slice(0, 300)}`);
            return { tool: "visualize" as const, topic, visual: null, failed: true };
          })
          .then((done) => {
            activity[index] = done;
            emit({ type: "activity_update", index, activity: done });
          }),
      );
      return "The visual is being drawn and appears next to the chat in a moment. Keep explaining; do not wait for it.";
    },
  });
  const { show_source, highlight, ...readTools } = allTools;
  const lecture = input.context.lecture
    ? lectureTools(ctx, input.context.lecture, input.learnerAnswered ?? false, note)
    : {};
  const tools = canDraw ? { ...allTools, ...lecture, visualize } : { ...allTools, ...lecture };
  return { tools, readTools, activity, drawing };
}

/** Characters a message takes up in a request. */
export const sizeOf = (m: ModelMessage) =>
  typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length;

/** Characters the tool descriptions and their schemas take up in a request. */
export function toolChars(tools: Record<string, Tool>): number {
  return Object.entries(tools).reduce(
    (sum, [name, t]) =>
      sum +
      name.length +
      (typeof t.description === "string" ? t.description.length : 0) +
      JSON.stringify(z.toJSONSchema(t.inputSchema as z.ZodType)).length,
    0,
  );
}

/** Measured on a turn: what the model carried for its last step, what it wrote, and tokens per character. */
export interface TurnUsage {
  input: number;
  output: number;
  ratio: number | null;
}

/** The last turns as plain lines, for prompts that need the gist of the conversation. */
export function recentLines(history: ModelMessage[], count = 6): string[] {
  return history
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-count)
    .map((m) => `${m.role === "user" ? "Learner" : "Tutor"}: ${String(m.content).slice(0, 800)}`);
}

/**
 * Runs one tutor turn and reports events as they happen. Resolves with what to store for the
 * assistant message. `current` is the page shown before this turn; highlights apply to it.
 */
export async function runTutorTurn(
  ctx: AiContext,
  input: {
    context: TutorContext;
    history: ModelMessage[];
    current: SourceView | null;
    abortSignal?: AbortSignal;
    /** A side question (/btw): no tools that change the shown page, plus the main conversation as context. */
    aside?: { transcript: { role: string; text: string }[]; mode?: "btw" | "deepen" };
    learnerAnswered?: boolean;
  },
  emit: (event: ChatStreamEvent) => void,
): Promise<{ text: string; activity: ToolActivity[]; messages: ModelMessage[]; usage: TurnUsage }> {
  const spec = chosenModel(ctx, "chat");
  const {
    tools: allTools,
    readTools,
    activity,
    drawing,
  } = createTutorTools(
    ctx,
    {
      context: input.context,
      current: input.current,
      recent: recentLines(input.history),
      abortSignal: input.abortSignal,
      learnerAnswered: input.learnerAnswered,
    },
    emit,
  );
  const tools = input.aside ? readTools : allTools;
  const language = agentLanguage(ctx.settings.get());
  const system = tutorSystemPrompt(input.context, language);
  const instructions = input.aside
    ? `${system}\n\n${asidePrompt(input.aside.transcript, input.aside.mode)}`
    : system;
  const result = streamText({
    model: ctx.model(spec),
    system: instructions,
    messages: input.history,
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
    abortSignal: input.abortSignal,
  });

  let text = "";
  for await (const part of result.fullStream) {
    if (part.type === "text-delta") {
      text += part.text;
      emit({ type: "text", text: part.text });
    } else if (part.type === "error") {
      throw part.error instanceof Error ? part.error : new Error(String(part.error));
    } else if (part.type === "start-step" && text && !text.endsWith("\n")) {
      // Text from several steps (before and after a tool call) reads as separate paragraphs.
      text += "\n\n";
      emit({ type: "text", text: "\n\n" });
    }
  }

  await Promise.all(drawing);
  const usage = await result.totalUsage;
  await recordUsage(ctx, ctx.settings, ctx.prices, {
    spec,
    purpose: "chat",
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    audioSeconds: 0,
  });
  // Each step answers with its own messages (assistant with tool calls, then tool results).
  const steps = await result.steps;
  const messages = steps.flatMap((step) => step.response.messages);
  const sent =
    instructions.length +
    toolChars(tools as Record<string, Tool>) +
    input.history.reduce((sum, m) => sum + sizeOf(m), 0);
  const firstInput = steps[0]?.usage.inputTokens ?? 0;
  return {
    text: text.trim(),
    activity,
    messages: dedupe(messages),
    usage: {
      input: steps.at(-1)?.usage.inputTokens ?? 0,
      output: usage.outputTokens ?? 0,
      ratio: firstInput > 0 ? firstInput / sent : null,
    },
  };
}

export const ASIDE_PROMPT = `This is a side question (/btw) asked in the middle of the session. Answer it briefly and directly, then stop: no follow-up questions, no exercises. You cannot open or highlight pages here; mention document and page in the text instead. The main conversation continues afterwards without this exchange.`;

export const DEEPEN_PROMPT = `This is /deepen, a side panel next to the session: the learner wants to go deeper on the concept being taught or discussed. Go beyond the module's depth: the details and the mechanism underneath, other explanations, an analogy, a contrast with a related idea, and many concrete examples (commands, numbers, code where it fits). Use short headed parts. You cannot open or highlight pages here; mention document and page in the text instead. Nothing here changes the lecture or the session: never propose unlocking or cards. The main conversation continues afterwards without this exchange.`;

/** The side-question rules plus the main conversation so far (text only, the last turns). */
export function asidePrompt(
  transcript: { role: string; text: string }[],
  mode: "btw" | "deepen" = "btw",
): string {
  const lines = transcript
    .slice(-ASIDE_HISTORY)
    .filter((m) => m.text)
    .map(
      (m) =>
        `${m.role === "user" ? "Learner" : "Tutor"}: ${m.text.length > 1500 ? `${m.text.slice(0, 1500)} …` : m.text}`,
    );
  return `${mode === "deepen" ? DEEPEN_PROMPT : ASIDE_PROMPT}\n\nMain conversation so far:\n${lines.join("\n\n") || "(nothing yet)"}`;
}

/** Steps may repeat messages of earlier steps; keep each once, in order. */
function dedupe(messages: ModelMessage[]): ModelMessage[] {
  const seen = new Set<string>();
  return messages.filter((m) => {
    const key = JSON.stringify(m);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Only what the card shows; the tutor's notes stay on the server. */
const compactionDto = ({ understood, shaky, open, from, to, at }: SessionCompaction): SessionCompaction => ({
  understood,
  shaky,
  open,
  from,
  to,
  at,
});

export function messageDto(m: {
  id: string;
  role: string;
  channel?: string;
  text: string;
  parts: unknown;
  createdAt: Date;
}): ChatMessageDto {
  const parts = m.parts as {
    activity?: ToolActivity[];
    dictated?: boolean;
    compaction?: SessionCompaction;
  } | null;
  const activity = parts?.activity;
  return {
    id: m.id,
    role: m.role === "user" ? "user" : "assistant",
    channel: m.channel === "voice" ? "voice" : "text",
    ...(parts?.dictated ? { dictated: true } : {}),
    text: m.text,
    activity: Array.isArray(activity) ? activity : [],
    ...(parts?.compaction ? { compaction: compactionDto(parts.compaction) } : {}),
    createdAt: m.createdAt.toISOString(),
  };
}

/** The page shown last in a transcript, so a reopened session shows it again. */
export function lastSource(messages: ChatMessageDto[]): SourceView | null {
  for (const m of [...messages].reverse()) {
    for (const a of [...m.activity].reverse()) {
      if (a.tool === "show_source" || a.tool === "highlight") return a.source;
    }
  }
  return null;
}
