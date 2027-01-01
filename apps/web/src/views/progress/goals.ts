import type { Goal } from "./stats.ts";

/** Colors of the learning goals in charts: long term as in the outline, until the exam in orange, the rest recedes. */
export const GOAL_COLOR: Record<Goal, string> = {
  long_term: "var(--accent)",
  until_exam: "var(--streak)",
  reference: "var(--line-strong)",
  open: "color-mix(in srgb, var(--line-strong) 45%, var(--surface-raised))",
};
export const goalLabel = (goal: Goal) =>
  goal === "open" ? ("goal.unassigned.label" as const) : (`goal.${goal}.label` as const);
