import type { DocumentSummary, ExtractionStatus, ModuleDetail, ModuleTermDto } from "@sokra/shared";
import { describe, expect, it } from "vitest";
import { guideState } from "./guide.ts";

const term = (patch: Partial<ModuleTermDto>): ModuleTermDto => ({
  id: crypto.randomUUID(),
  label: "BRDF",
  conceptId: null,
  goal: null,
  suggested: false,
  examHint: false,
  state: "in_rotation",
  learned: false,
  lapsing: false,
  definition: null,
  notation: null,
  sources: [],
  weaklySourced: false,
  ...patch,
});

const moduleWith = (terms: ModuleTermDto[], chapters = 1): ModuleDetail => ({
  id: "m",
  name: "Rendering",
  semester: null,
  lecturer: null,
  examDate: null,
  archivedAt: null,
  kind: "material",
  chapterCount: chapters,
  goals: { long_term: 0, until_exam: 0, reference: 0, unassigned: 0 },
  unlocking: false,
  progress: { total: 0, known: 0, inRotation: 0, learned: 0 },
  chapters: [],
  nextChapterId: null,
  continueLectureId: null,
  outline: chapters
    ? [
        {
          id: "n",
          title: "Light",
          sources: [],
          terms: [],
          children: [{ id: "c", title: "BRDF", sources: [], terms, children: [] }],
        },
      ]
    : [],
  dismissed: [],
});

const doc = (status: DocumentSummary["status"]) => ({ status }) as DocumentSummary;
const idle: ExtractionStatus = {
  state: "idle",
  chaptersDone: 0,
  chaptersTotal: 0,
  proposed: 0,
  error: null,
  available: true,
  chaptersWithMaterial: 1,
};
const noCards = { total: 0, reviewed: 0, due: 0 };

describe("guideState", () => {
  it("starts at the outline, then the material", () => {
    expect(
      guideState({ module: moduleWith([], 0), documents: [], extraction: idle, cards: noCards }).current,
    ).toBe("outline");
    const indexing = guideState({
      module: moduleWith([]),
      documents: [doc("processing")],
      extraction: idle,
      cards: noCards,
    });
    expect(indexing.current).toBe("material");
    expect(indexing.counts.indexing).toBe(1);
  });

  it("asks for concepts once material is ready, then for goals on open proposals", () => {
    const ready = [doc("ready")];
    expect(
      guideState({ module: moduleWith([]), documents: ready, extraction: idle, cards: noCards }).current,
    ).toBe("concepts");
    const proposed = moduleWith([
      term({ conceptId: "a", suggested: true }),
      term({ conceptId: "b", goal: "long_term" }),
    ]);
    const state = guideState({ module: proposed, documents: ready, extraction: idle, cards: noCards });
    expect(state.current).toBe("goals");
    expect(state.counts).toMatchObject({ concepts: 2, proposals: 1, learning: 1 });
  });

  it("goes on to learning when every proposal is decided, and ends after the first review", () => {
    const decided = moduleWith([
      term({ conceptId: "a", goal: "until_exam" }),
      term({ conceptId: "b", goal: "reference" }),
    ]);
    const input = { module: decided, documents: [doc("ready")], extraction: idle };
    expect(guideState({ ...input, cards: { total: 1, reviewed: 0, due: 1 } }).current).toBe("learn");
    expect(guideState({ ...input, cards: { total: 1, reviewed: 1, due: 0 } }).current).toBeNull();
  });

  it("starts with a lecture when no concept is covered yet, with a review once cards are due", () => {
    const module = {
      ...moduleWith([term({ conceptId: "a", goal: "long_term", state: "not_covered" })]),
      unlocking: true,
      nextChapterId: "n",
    };
    const input = { module, documents: [doc("ready")], extraction: idle };
    expect(guideState({ ...input, cards: noCards })).toMatchObject({ current: "learn", lectureFirst: true });
    expect(guideState({ ...input, cards: { total: 1, reviewed: 0, due: 1 } }).lectureFirst).toBe(false);
  });

  it("does not count reference-only concepts as learning", () => {
    const onlyReference = moduleWith([term({ conceptId: "a", goal: "reference" })]);
    const state = guideState({
      module: onlyReference,
      documents: [doc("ready")],
      extraction: idle,
      cards: noCards,
    });
    expect(state.current).toBe("goals");
  });
});
