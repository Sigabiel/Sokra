import type { DataContext } from "./db.ts";

/** Fixed IDs, so seeding twice updates the example instead of duplicating it. */
export const EXAMPLE_MODULE_ID = "019b0000-0000-7000-8000-000000000001";
/** An interview for a research module, half way through, to show the research flow. */
export const EXAMPLE_RESEARCH_ID = "019b0000-0000-7000-8000-000000000002";
/** A research module that unlocks concepts through lectures, with one lecture on its second chapter. */
export const EXAMPLE_LECTURE_MODULE_ID = "019b0000-0000-7000-8000-000000000003";
export const EXAMPLE_LECTURE_ID = "019b0000-0000-7000-8000-000000000004";
const id = (n: number) => `019b0000-0000-7000-8000-${String(n).padStart(12, "0")}`;

type Goal = "long_term" | "until_exam" | "reference" | null;
interface OutlineSeed {
  title: string;
  terms?: { label: string; goal: Goal; concept?: string }[];
  children?: OutlineSeed[];
}

const OUTLINE: OutlineSeed[] = [
  {
    title: "Metric spaces",
    terms: [
      { label: "Metric", goal: "long_term" },
      { label: "Open ball", goal: "until_exam" },
      { label: "Cauchy sequence", goal: "long_term" },
    ],
  },
  {
    title: "Differentiation in ℝⁿ",
    children: [
      {
        title: "Partial derivatives",
        terms: [
          { label: "Partial derivative", goal: "long_term" },
          { label: "Proof of Schwarz's theorem", goal: "reference" },
        ],
      },
      {
        title: "The gradient",
        terms: [
          { label: "Gradient ∇f", goal: "long_term", concept: "gradient" },
          { label: "Jacobian matrix", goal: "until_exam" },
        ],
      },
    ],
  },
  {
    title: "Implicit functions",
    terms: [{ label: "Implicit function theorem", goal: null }],
  },
];

/**
 * Example module "Analysis II" for trying the app without real material. Idempotent.
 * Content is English sample data; real modules keep the language of their material.
 */
export async function seedExample({ db, deviceId }: DataContext) {
  await db.module.upsert({
    where: { id: EXAMPLE_MODULE_ID },
    update: {},
    create: {
      id: EXAMPLE_MODULE_ID,
      name: "Analysis II",
      semester: "Winter 2026/27",
      lecturer: "Prof. Kessler",
      examDate: new Date("2027-02-18T00:00:00Z"),
      unlocking: true,
      deviceId,
    },
  });

  const gradientId = id(900);
  await db.concept.upsert({
    where: { id: gradientId },
    update: {},
    create: {
      id: gradientId,
      name: "Gradient",
      aliases: ["∇f", "Gradient vector"],
      shortDefinition: "Vector of all partial derivatives of a scalar function.",
      lang: "en",
      deviceId,
    },
  });
  await db.conceptContext.upsert({
    where: { conceptId_moduleId: { conceptId: gradientId, moduleId: EXAMPLE_MODULE_ID } },
    update: {},
    create: {
      conceptId: gradientId,
      moduleId: EXAMPLE_MODULE_ID,
      definitionInContext:
        "For f: ℝⁿ → ℝ, ∇f(x) = (∂f/∂x₁, …, ∂f/∂xₙ); it points in the direction of steepest ascent.",
      notation: "∇f",
      deviceId,
    },
  });

  let n = 100;
  const insert = async (nodes: OutlineSeed[], parentId: string | null) => {
    for (const [i, node] of nodes.entries()) {
      const nodeId = id(n++);
      await db.moduleOutlineNode.upsert({
        where: { id: nodeId },
        update: {},
        create: {
          id: nodeId,
          moduleId: EXAMPLE_MODULE_ID,
          parentId,
          position: i + 1,
          title: node.title,
          deviceId,
        },
      });
      for (const [j, term] of (node.terms ?? []).entries()) {
        const termId = id(n++);
        await db.moduleTerm.upsert({
          where: { id: termId },
          update: {},
          create: {
            id: termId,
            outlineNodeId: nodeId,
            label: term.label,
            goal: term.goal,
            conceptId: term.concept === "gradient" ? gradientId : null,
            // The gradient was covered already; the other concepts wait for a lecture.
            state: term.concept ? "in_rotation" : "not_covered",
            position: j + 1,
            deviceId,
          },
        });
      }
      await insert(node.children ?? [], nodeId);
    }
  };
  await insert(OUTLINE, null);

  await seedResearch({ db, deviceId });
  await seedLectures({ db, deviceId });
}

/**
 * "DevOps foundations": a researched module whose concepts are known or not covered yet (no card is
 * scheduled, so the example adds nothing due), and an empty lecture on "Containers".
 */
async function seedLectures({ db, deviceId }: Pick<DataContext, "db" | "deviceId">) {
  await db.module.upsert({
    where: { id: EXAMPLE_LECTURE_MODULE_ID },
    update: {},
    create: {
      id: EXAMPLE_LECTURE_MODULE_ID,
      name: "DevOps foundations",
      kind: "research",
      goal: "Junior DevOps role. Done when the whole module is learned.",
      depth: "working",
      unlocking: true,
      deviceId,
    },
  });
  const chapters: { title: string; terms: [string, string, "known" | "not_covered"][] }[] = [
    {
      title: "Linux for operations",
      terms: [
        ["Linux file system hierarchy", "The standard layout of directories on a Linux system.", "known"],
        ["Process", "A running program with its own memory and process ID.", "not_covered"],
      ],
    },
    {
      title: "Containers",
      terms: [
        [
          "Container image",
          "A read-only template of stacked layers that a container starts from.",
          "not_covered",
        ],
        [
          "Namespace",
          "A Linux kernel feature that gives a process its own view of a resource.",
          "not_covered",
        ],
        [
          "cgroup",
          "A Linux kernel feature that limits the resources a group of processes may use.",
          "not_covered",
        ],
      ],
    },
    {
      title: "CI/CD pipelines",
      terms: [["Pipeline", "Automated steps from a commit to a deployment.", "not_covered"]],
    },
  ];
  let n = 960;
  for (const [i, chapter] of chapters.entries()) {
    const nodeId = id(n++);
    await db.moduleOutlineNode.upsert({
      where: { id: nodeId },
      update: {},
      create: {
        id: nodeId,
        moduleId: EXAMPLE_LECTURE_MODULE_ID,
        position: i + 1,
        title: chapter.title,
        deviceId,
      },
    });
    for (const [j, [label, definition, state]] of chapter.terms.entries()) {
      const conceptId = id(n++);
      const termId = id(n++);
      await db.concept.upsert({
        where: { id: conceptId },
        update: {},
        create: { id: conceptId, name: label, shortDefinition: definition, lang: "en", deviceId },
      });
      await db.conceptContext.upsert({
        where: { conceptId_moduleId: { conceptId, moduleId: EXAMPLE_LECTURE_MODULE_ID } },
        update: {},
        create: { conceptId, moduleId: EXAMPLE_LECTURE_MODULE_ID, definitionInContext: definition, deviceId },
      });
      await db.moduleTerm.upsert({
        where: { id: termId },
        update: {},
        create: {
          id: termId,
          outlineNodeId: nodeId,
          label,
          conceptId,
          goal: "long_term",
          state,
          position: j + 1,
          deviceId,
        },
      });
    }
    if (i === 1)
      await db.session.upsert({
        where: { id: EXAMPLE_LECTURE_ID },
        update: {},
        create: {
          id: EXAMPLE_LECTURE_ID,
          kind: "lecture",
          moduleId: EXAMPLE_LECTURE_MODULE_ID,
          outlineNodeId: nodeId,
          title: chapter.title,
          deviceId,
        },
      });
  }
}

/** The example research interview: the learner answered once, the depth is still open. */
async function seedResearch({ db, deviceId }: Pick<DataContext, "db" | "deviceId">) {
  const sessionId = id(950);
  await db.session.upsert({
    where: { id: sessionId },
    update: {},
    create: { id: sessionId, kind: "interview", title: "DevOps", deviceId },
  });
  const messages = [
    {
      id: id(951),
      role: "user" as const,
      text: "I finish my CS degree in spring. Git and Bash I use daily, I know Linux and HTTP from uni, Python too. Docker I have only used by copying commands. I want to apply for junior DevOps jobs.",
      parts: undefined,
    },
    {
      id: id(952),
      role: "assistant" as const,
      text: "Then Git, Bash, the Linux file system, HTTP and Python go into the module as concepts you know: no cards for them. Docker we start from scratch.\n\nHow deep should it go?",
      parts: { choices: { kind: "depth", options: [] }, pushback: null },
    },
  ];
  for (const [i, m] of messages.entries())
    await db.message.upsert({
      where: { id: m.id },
      update: {},
      create: { ...m, sessionId, deviceId, createdAt: new Date(Date.UTC(2026, 11, 18, 9, i)) },
    });
  await db.researchRun.upsert({
    where: { id: EXAMPLE_RESEARCH_ID },
    update: {},
    create: {
      id: EXAMPLE_RESEARCH_ID,
      sessionId,
      brief: {
        topic: "DevOps",
        goal: "Junior DevOps role. Done when the whole module is learned.",
        known: ["Git basics", "Bash scripting", "Linux file system", "HTTP", "Python"],
      },
      budgetUsd: 3,
      deviceId,
    },
  });
}
