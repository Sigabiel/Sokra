/**
 * Lectures: a session that teaches one chapter one to one and unlocks its concepts with evidence
 * (docs/architecture.md, "Lectures and unlocking concepts"). The tutor gets the chapter's concepts
 * with their states and definition cards, and three tools: propose_unlock (needs evidence from an
 * answer of the learner; the learner confirms), propose_card (a card the definition card does not
 * cover, stored as a proposal) and, through propose_unlock, an improved definition card.
 */
import type {
  LectureConcept,
  LecturePlan,
  LecturePrerequisites,
  TermState,
  ToolActivity,
} from "@sokra/shared";
import { tool } from "ai";
import { z } from "zod";
import type { AiContext } from "../ai/run.ts";
import { loadCards } from "../cards/store.ts";
import { agentLanguage } from "../settings/store.ts";
import { loadPace } from "./pace.ts";
import { cardsByConcept, counts, isLearned } from "./progress.ts";

const LIVE = { deletedAt: null } as const;
/** Evidence must say something: at least this many characters. */
const MIN_EVIDENCE = 20;
/** The learner's answer must be more than a word or two. */
const MIN_ANSWER_WORDS = 3;

export const STATE_NOTE: Record<TermState, string> = {
  not_covered: "not covered yet",
  in_rotation: "in rotation",
  known: "known (no card, skip it)",
};

export interface LectureConceptContext {
  termId: string;
  label: string;
  conceptId: string | null;
  state: TermState;
  definition: string | null;
  definitionCard: { id: string; back: string } | null;
}

export interface LectureContext {
  sessionId: string;
  moduleId: string;
  depth: string | null;
  concepts: LectureConceptContext[];
  repeat: { termId: string; label: string } | null;
}

export const LECTURE_PROMPT = `This session is a lecture: you teach the current chapter one to one, concept by concept, from its sources, generated as you go (there is no script).

How a lecture works:
- Teach the concepts that are not covered yet, in the order listed, one at a time. Skip known concepts (mention them only as a bridge); concepts in rotation need at most a one-line recap.
- For each concept: open its source with show_source, explain it in small steps with an example, then ask one check question that can only be answered with understanding (never a yes/no question).
- Unlocking needs evidence. Only after the learner answered a check question well, call propose_unlock with the concept's term id and the evidence: what the learner said that shows understanding, in one sentence addressed to them ("You explained that …"). Never propose without such an answer; when in doubt, ask another question. The learner confirms the proposal; then go on with the next concept.
- Cards: every concept already has a definition card (front: its name, back: the definition card text below). Pass definition_back with propose_unlock only when that card should be improved, for example with a distinction the learner needed. Call propose_card only for something the definition card does not cover (a distinction, a typical mistake, a worked example), never for a card that repeats the definition.
- When the learner says they already know a concept, believe them: they mark it known with the "I know this" button next to the plan. Move on.
- When the learner asks for more depth than the module's depth, answer briefly and suggest /deepen, a side panel for details, other explanations and many examples.
- When every concept is covered or known, sum up the chapter and suggest reviewing or the next chapter.`;

export const REPEAT_PROMPT = `This is a short repeat lecture on one concept whose cards keep failing in review. It is already in the rotation and stays there. Find out with one or two questions what is unclear, explain it again in a different way (another example, an analogy, a contrast), and check with a question. Improve the definition card or add a card with propose_card only when that would prevent the same mistake. Keep it short.`;

export function lecturePrompt(c: LectureContext): string {
  const lines = c.concepts.map(
    (t) =>
      `- [${t.termId}] ${t.label} (${STATE_NOTE[t.state]})${t.definition ? `: ${t.definition}` : ""}${
        t.definitionCard ? `\n  definition card: "${t.definitionCard.back}"` : ""
      }`,
  );
  return [
    c.repeat ? `${REPEAT_PROMPT}\n\nConcept to repeat: ${c.repeat.label}` : LECTURE_PROMPT,
    c.depth ? `Depth of the module: ${c.depth}` : "",
    `Concepts of this chapter, as [term id] name (state): definition:\n${lines.join("\n") || "(none)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export type UnlockCheck = "ok" | "unknown_concept" | "not_open" | "no_evidence" | "no_answer";

/**
 * Whether the tutor may propose unlocking: the concept is in the chapter and not covered yet, the
 * evidence says something, and the learner has answered the tutor (this turn replies to a learner
 * message of a few words that came after an earlier tutor message).
 */
export function unlockCheck(input: {
  state: TermState | null;
  evidence: string;
  learnerAnswered: boolean;
}): UnlockCheck {
  if (input.state === null) return "unknown_concept";
  if (input.state !== "not_covered") return "not_open";
  if (input.evidence.trim().length < MIN_EVIDENCE) return "no_evidence";
  if (!input.learnerAnswered) return "no_answer";
  return "ok";
}

/** Whether the newest learner message answers the tutor: a tutor message came first, and it says something. */
export function learnerAnswered(messages: { role: string; text: string }[]): boolean {
  const last = messages.at(-1);
  if (last?.role !== "user") return false;
  const words = last.text.trim().split(/\s+/).filter(Boolean).length;
  return words >= MIN_ANSWER_WORDS && messages.slice(0, -1).some((m) => m.role === "assistant");
}

const CHECK_REPLY: Record<Exclude<UnlockCheck, "ok">, string> = {
  unknown_concept: "No such concept in this chapter. Use a term id from the list.",
  not_open: "This concept is already in rotation or known; go on with the next one.",
  no_evidence:
    "Not proposed: say what the learner said that shows understanding (the evidence), in one sentence.",
  no_answer:
    "Not proposed: the learner has not answered a check question yet. Ask one and wait for the answer.",
};

/** The lecture tools for one tutor turn. `note` reports an activity line to the chat. */
export function lectureTools(
  ctx: AiContext,
  c: LectureContext,
  answered: boolean,
  note: (a: ToolActivity) => void,
) {
  const { db, deviceId } = ctx;
  const find = (termId: string) =>
    c.concepts.find((t) => t.termId === termId) ??
    c.concepts.find((t) => t.label.toLowerCase() === termId.toLowerCase());
  return {
    propose_unlock: tool({
      description:
        "Proposes adding a concept to the learner's review rotation, after they showed understanding (answered a check question). The learner confirms. Optionally improves the definition card instead of a new card.",
      inputSchema: z.object({
        term_id: z.string().describe("The concept's term id from the list"),
        evidence: z
          .string()
          .describe(
            "What the learner said that shows understanding, addressed to them: 'You explained that …'",
          ),
        definition_back: z
          .string()
          .optional()
          .describe("Improved back of the definition card, only when the current one should change"),
      }),
      execute: async ({ term_id, evidence, definition_back }) => {
        const concept = find(term_id);
        const term = concept
          ? await db.moduleTerm.findFirst({ where: { id: concept.termId, ...LIVE }, select: { state: true } })
          : null;
        const check = unlockCheck({ state: term?.state ?? null, evidence, learnerAnswered: answered });
        if (check !== "ok" || !concept) return CHECK_REPLY[check === "ok" ? "unknown_concept" : check];
        const card = concept.definitionCard;
        const after = definition_back?.trim();
        note({
          tool: "propose_unlock",
          termId: concept.termId,
          concept: concept.label,
          evidence: evidence.trim(),
          definition:
            card && after && after !== card.back ? { cardId: card.id, before: card.back, after } : null,
          status: "open",
        });
        return "Proposed. The learner decides with the buttons under your message; do not ask them to confirm in words. Go on.";
      },
    }),
    propose_card: tool({
      description:
        "Proposes a flashcard for something the definition card does not cover (a distinction, a typical mistake, a worked example). Stored as a proposal the learner accepts in the card editor.",
      inputSchema: z.object({
        term_id: z.string().optional().describe("The concept's term id, when the card belongs to one"),
        front: z.string().min(3),
        back: z.string().min(1),
      }),
      execute: async ({ term_id, front, back }) => {
        const concept = term_id ? find(term_id) : undefined;
        const conceptRow = concept?.conceptId
          ? await db.concept.findFirst({
              where: { id: concept.conceptId },
              select: {
                lang: true,
                contexts: { where: { moduleId: c.moduleId, ...LIVE }, select: { id: true } },
              },
            })
          : null;
        const card = await db.card.create({
          data: {
            status: "proposed",
            kind: "question",
            moduleId: c.moduleId,
            conceptId: concept?.conceptId ?? null,
            conceptContextId: conceptRow?.contexts[0]?.id ?? null,
            sessionId: c.sessionId,
            front: front.trim(),
            back: back.trim(),
            lang: conceptRow?.lang ?? agentLanguage(ctx.settings.get())?.code ?? "en",
            deviceId,
          },
        });
        note({
          tool: "propose_card",
          cardId: card.id,
          concept: concept?.label ?? null,
          front: card.front,
          back: card.back,
        });
        return "Proposed as a card; the learner accepts it in the card editor.";
      },
    }),
  };
}

/** Loads what a lecture's prompt and tools need. */
export async function lectureContext(
  ctx: AiContext,
  session: { id: string; moduleId: string; repeatTermId: string | null },
  nodeIds: string[],
): Promise<LectureContext> {
  const { db } = ctx;
  const module = await db.module.findFirstOrThrow({ where: { id: session.moduleId } });
  const terms = await db.moduleTerm.findMany({
    where: { outlineNodeId: { in: nodeIds }, ...LIVE },
    orderBy: [{ outlineNodeId: "asc" }, { position: "asc" }],
    include: {
      concept: {
        select: { shortDefinition: true, contexts: { where: { moduleId: module.id, ...LIVE } } },
      },
    },
  });
  const ordered = nodeIds.flatMap((id) => terms.filter((t) => t.outlineNodeId === id));
  const conceptIds = ordered.map((t) => t.conceptId).filter((id): id is string => Boolean(id));
  const cards = await db.card.findMany({
    where: { ...LIVE, moduleId: module.id, kind: "definition", conceptId: { in: conceptIds } },
    select: { id: true, conceptId: true, back: true },
  });
  const repeat = session.repeatTermId ? ordered.find((t) => t.id === session.repeatTermId) : undefined;
  return {
    sessionId: session.id,
    moduleId: module.id,
    depth: module.depth,
    concepts: ordered
      .filter((t) => counts(t))
      .map((t) => {
        const card = cards.find((c) => c.conceptId === t.conceptId);
        return {
          termId: t.id,
          label: t.label,
          conceptId: t.conceptId,
          state: t.state,
          definition: t.concept?.contexts[0]?.definitionInContext || t.concept?.shortDefinition || null,
          definitionCard: card ? { id: card.id, back: card.back } : null,
        };
      }),
    repeat: repeat ? { termId: repeat.id, label: repeat.label } : null,
  };
}

interface ChapterConcepts {
  id: string;
  number: string;
  title: string;
  concepts: { conceptId: string | null; label: string; state: TermState }[];
}

/**
 * What this chapter builds on that is not covered yet: the earlier chapter holding a prerequisite
 * (by the concepts' prerequisite relations) that is not covered, else the first earlier chapter
 * with concepts not covered. At most three concept names, prerequisites first.
 */
export function findPrerequisites(
  chapters: ChapterConcepts[],
  current: number,
  prerequisiteIds: Set<string>,
): LecturePrerequisites | null {
  const earlier = chapters.slice(0, Math.max(0, current));
  const open = (c: ChapterConcepts) => c.concepts.filter((t) => t.state === "not_covered");
  const linked = earlier.find((c) =>
    open(c).some((t) => t.conceptId !== null && prerequisiteIds.has(t.conceptId)),
  );
  const chapter = linked ?? earlier.find((c) => open(c).length > 0);
  if (!chapter) return null;
  const names = open(chapter)
    .sort(
      (a, b) =>
        Number(b.conceptId !== null && prerequisiteIds.has(b.conceptId)) -
        Number(a.conceptId !== null && prerequisiteIds.has(a.conceptId)),
    )
    .slice(0, 3)
    .map((t) => t.label);
  return {
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    chapterTitle: chapter.title,
    concepts: names,
  };
}

/** The lecture plan next to the chat: the chapter's concepts, prerequisites and the daily pace. */
export async function lecturePlan(
  ctx: AiContext,
  session: { id: string; moduleId: string; outlineNodeId: string; repeatTermId: string | null },
  outline: { id: string; number: string; title: string; depth: number }[],
  tzOffset: number | null,
  now = new Date(),
): Promise<LecturePlan> {
  const { db } = ctx;
  const module = await db.module.findFirstOrThrow({ where: { id: session.moduleId } });
  const tops = outline.filter((l) => l.depth === 0);
  const below = (id: string) => {
    const start = outline.findIndex((l) => l.id === id);
    const root = outline[start];
    if (!root) return [];
    const ids = [root.id];
    for (const l of outline.slice(start + 1)) {
      if (l.depth <= root.depth) break;
      ids.push(l.id);
    }
    return ids;
  };
  const terms = await db.moduleTerm.findMany({
    where: { ...LIVE, outlineNode: { ...LIVE, moduleId: module.id } },
    orderBy: { position: "asc" },
    select: { id: true, label: true, conceptId: true, state: true, goal: true, outlineNodeId: true },
  });
  const termsOf = (ids: string[]) =>
    ids.flatMap((id) => terms.filter((t) => t.outlineNodeId === id)).filter((t) => counts(t));
  const chapterIds = below(session.outlineNodeId);
  const chapterTerms = termsOf(chapterIds);
  const cards = cardsByConcept(await loadCards(ctx, { moduleId: module.id, status: "active" }));
  const firstOpen = chapterTerms.find((t) => t.state === "not_covered");
  const concepts: LectureConcept[] = chapterTerms.map((t) => {
    const c = t.conceptId ? cards.get(t.conceptId) : undefined;
    return {
      termId: t.id,
      label: t.label,
      state: t.state,
      now: t.id === firstOpen?.id,
      learned: isLearned(t.state, c),
      cards: c?.intervals.length ?? 0,
    };
  });

  const line = outline.find((l) => l.id === session.outlineNodeId);
  const top = tops.find((c) => below(c.id).includes(session.outlineNodeId)) ?? tops[0] ?? null;
  const chapters: ChapterConcepts[] = tops.map((c) => ({
    id: c.id,
    number: c.number,
    title: c.title,
    concepts: termsOf(below(c.id)),
  }));
  const conceptIds = chapterTerms.map((t) => t.conceptId).filter((id): id is string => Boolean(id));
  const relations = conceptIds.length
    ? await db.conceptRelation.findMany({
        where: { ...LIVE, type: "prerequisite", fromId: { in: conceptIds } },
        select: { toId: true },
      })
    : [];
  const prerequisites =
    session.repeatTermId || !top
      ? null
      : findPrerequisites(chapters, tops.indexOf(top), new Set(relations.map((r) => r.toId)));
  const repeat = session.repeatTermId ? terms.find((t) => t.id === session.repeatTermId) : undefined;
  return {
    sessionId: session.id,
    moduleId: module.id,
    moduleName: module.name,
    chapterId: session.outlineNodeId,
    chapterNumber: line?.number ?? "",
    chapterTitle: line?.title ?? "",
    chapterCount: tops.length,
    repeat: repeat ? { termId: repeat.id, label: repeat.label } : null,
    concepts,
    prerequisites,
    pace: await loadPace(
      { ...ctx, dailyGoal: ctx.settings.get().streak.dailyGoal },
      { sessionId: session.id, moduleId: module.id, chapterTerms },
      tzOffset,
      now,
    ),
  };
}
