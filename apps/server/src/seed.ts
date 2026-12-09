import type { DataContext } from "./db.ts";

/** Fixed IDs, so seeding twice updates the example instead of duplicating it. */
export const EXAMPLE_MODULE_ID = "019b0000-0000-7000-8000-000000000001";
const id = (n: number) => `019b0000-0000-7000-8000-${String(n).padStart(12, "0")}`;

interface OutlineSeed {
  title: string;
  terms: { label: string; goal: "long_term" | "until_exam" | "reference" | null; concept?: string }[];
}

const OUTLINE: OutlineSeed[] = [
  {
    title: "1 Metric spaces",
    terms: [
      { label: "Metric", goal: "long_term" },
      { label: "Open ball", goal: "until_exam" },
      { label: "Cauchy sequence", goal: "long_term" },
    ],
  },
  {
    title: "2 Differentiation in ℝⁿ",
    terms: [
      { label: "Partial derivative", goal: "long_term" },
      { label: "Gradient ∇f", goal: "long_term", concept: "gradient" },
      { label: "Jacobian matrix", goal: "until_exam" },
      { label: "Proof of Schwarz's theorem", goal: "reference" },
    ],
  },
  {
    title: "3 Implicit functions",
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
    create: { id: EXAMPLE_MODULE_ID, name: "Analysis II", semester: "Winter 2026/27", deviceId },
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
  for (const [i, chapter] of OUTLINE.entries()) {
    const nodeId = id(n++);
    await db.moduleOutlineNode.upsert({
      where: { id: nodeId },
      update: {},
      create: { id: nodeId, moduleId: EXAMPLE_MODULE_ID, position: i + 1, title: chapter.title, deviceId },
    });
    for (const [j, term] of chapter.terms.entries()) {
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
          position: j + 1,
          deviceId,
        },
      });
    }
  }
}
