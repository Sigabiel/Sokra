import type { DocumentSummary, ExtractionStatus, ModuleDetail, ModuleTermDto } from "@sokra/shared";

/** The way from a new module to learning it, in order. */
export const GUIDE_STEPS = ["outline", "material", "concepts", "goals", "learn"] as const;
export type GuideStepId = (typeof GUIDE_STEPS)[number];

export interface GuideInput {
  module: ModuleDetail;
  documents: DocumentSummary[];
  extraction: ExtractionStatus | undefined;
  /** Cards of the module that are learned, and how many were reviewed at least once. */
  cards: { total: number; reviewed: number; due: number };
}

export interface GuideState {
  done: Record<GuideStepId, boolean>;
  /** The first step not done; null once the learner has reviewed cards of a set-up module. */
  current: GuideStepId | null;
  /** The module unlocks concepts and nothing is due: learning starts with a lecture, not a review. */
  lectureFirst: boolean;
  counts: {
    chapters: number;
    documents: number;
    indexing: number;
    failed: number;
    concepts: number;
    proposals: number;
    learning: number;
  };
}

export function allTerms(module: ModuleDetail): ModuleTermDto[] {
  const walk = (nodes: ModuleDetail["outline"]): ModuleTermDto[] =>
    nodes.flatMap((n) => [...n.terms, ...walk(n.children)]);
  return walk(module.outline);
}

export function guideState({ module, documents, extraction, cards }: GuideInput): GuideState {
  const terms = allTerms(module);
  const ready = documents.filter((d) => d.status === "ready").length;
  const counts = {
    chapters: module.chapterCount,
    documents: ready,
    indexing: documents.filter((d) => d.status === "queued" || d.status === "processing").length,
    failed: documents.filter((d) => d.status === "failed").length,
    concepts: terms.filter((t) => t.conceptId).length,
    proposals: terms.filter((t) => t.suggested).length,
    learning: terms.filter((t) => t.conceptId && (t.goal === "long_term" || t.goal === "until_exam")).length,
  };
  const done: Record<GuideStepId, boolean> = {
    outline: counts.chapters > 0,
    material: ready > 0,
    // Concepts can also come from the outline itself once extraction linked them.
    concepts: counts.concepts > 0 || extraction?.state === "done",
    goals: counts.proposals === 0 && counts.learning > 0,
    learn: cards.reviewed > 0,
  };
  const current = GUIDE_STEPS.find((step) => !done[step]) ?? null;
  const lectureFirst = module.unlocking && module.nextChapterId !== null && cards.due === 0;
  return { done, current, lectureFirst, counts };
}
