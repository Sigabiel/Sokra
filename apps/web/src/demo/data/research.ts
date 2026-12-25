import type { ResearchBrief, ResearchConcept, ResearchPlan } from "@sokra/shared";

/** The research behind the containers module (finished and accepted). */
export const CONTAINERS_BRIEF: ResearchBrief = {
  topic: "Containers from the ground up",
  goal: "Understand what a container really is, and run a small web app with a database in containers.",
  known: ["Process"],
  depth: "working",
  inScope: ["Linux namespaces and cgroups", "Images and builds", "Data and networking", "Compose"],
  later: ["Kubernetes", "Image security scanning"],
  timePerWeek: "about 4 hours a week",
  chapters: { min: 4, max: 5 },
  budgetUsd: 3,
};

/** A finished research run whose plan still waits for the learner's review. */
export const MEMORY_BRIEF: ResearchBrief = {
  topic: "How memory works",
  goal: "Know why some ways of studying work better, and plan my own learning with it.",
  known: ["Long-term memory"],
  depth: "overview",
  inScope: ["Working memory", "Forgetting", "Retrieval and spacing"],
  later: ["Neurobiology of memory", "Memory disorders"],
  timePerWeek: "about 2 hours a week",
  chapters: { min: 2, max: 4 },
  budgetUsd: 2,
};

const SOURCES = {
  forgetting: {
    sectionId: "web-forget-1",
    documentId: "web-forget",
    url: "https://example.org/memory-primer/forgetting",
    site: "memory-primer.example.org",
    title: "The forgetting curve",
    trust: "primary",
    page: 1,
  },
  retrieval: {
    sectionId: "web-recall-1",
    documentId: "web-recall",
    url: "https://example.org/memory-primer/retrieval",
    site: "memory-primer.example.org",
    title: "Retrieval practice",
    trust: "primary",
    page: 1,
  },
  working: {
    sectionId: "web-wm-1",
    documentId: "web-wm",
    url: "https://example.com/mind-handbook/working-memory",
    site: "mind-handbook.example.com",
    title: "Working memory and chunks",
    trust: "reference",
    page: 1,
  },
} as const;

const concept = (
  name: string,
  definition: string,
  source: keyof typeof SOURCES,
  quote: string,
  relations: ResearchConcept["relations"] = [],
  known = false,
): ResearchConcept => ({
  name,
  shortDefinition: definition,
  definitionInContext: definition,
  known,
  relations,
  sources: [{ ...SOURCES[source], quote }],
});

const illusion = concept(
  "Illusion of fluency",
  "Taking a text that is easy to read for one that is understood.",
  "retrieval",
  "the text looks familiar, but familiar is not the same as known",
);

export const MEMORY_PLAN: ResearchPlan = {
  chapters: [
    {
      title: "Where memories are kept",
      summary: "The small workspace of the moment, the large store behind it, and how one feeds the other.",
      concepts: [
        concept(
          "Working memory",
          "Holds the few things you are thinking about right now.",
          "working",
          "Working memory holds only a handful of items at a time.",
        ),
        concept(
          "Long-term memory",
          "Keeps what you know for years, in principle without a limit.",
          "working",
          "What counts as one item depends on what you know",
          [],
          true,
        ),
        concept(
          "Chunking",
          "Joining small pieces into one meaningful unit, so they take up one place in working memory.",
          "working",
          "Joining small pieces into one meaningful unit is called chunking.",
          [{ type: "prerequisite", target: "Working memory" }],
        ),
      ],
    },
    {
      title: "Why we forget",
      summary: "How fast memories fade, and what makes the curve flatter.",
      concepts: [
        concept(
          "Forgetting curve",
          "How much is still remembered over time: it falls quickly at first, then more slowly.",
          "forgetting",
          "Most of what we forget, we forget soon after learning it.",
        ),
        concept(
          "Memory stability",
          "How long a memory lasts before it is likely to be forgotten. Each successful recall raises it.",
          "forgetting",
          "Every successful recall makes the curve flatter.",
          [{ type: "prerequisite", target: "Forgetting curve" }],
        ),
      ],
    },
    {
      title: "Learning that lasts",
      summary: "What the first two chapters mean for how you study.",
      concepts: [
        concept(
          "Retrieval practice",
          "Learning by recalling from memory instead of reading again.",
          "retrieval",
          "Getting something out of memory strengthens it more than putting it in once more.",
        ),
        concept(
          "Spacing effect",
          "The same number of reviews works better when they are spread over time.",
          "forgetting",
          "the gap to the next review can grow each time",
          [{ type: "prerequisite", target: "Memory stability" }],
        ),
      ],
    },
  ],
  dropped: [
    { name: "Synaptic plasticity", code: "out_of_scope", reason: "Neurobiology is left for a later module." },
    { name: "Testing effect", code: "duplicate", reason: "Another name for retrieval practice." },
    { name: "Illusion of fluency", code: "few_sources", chapter: 2, concept: illusion },
  ],
  known: ["Long-term memory"],
};
