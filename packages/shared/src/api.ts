/** Response and request shapes of the local API. Timestamps are ISO 8601 strings; calendar dates are YYYY-MM-DD. */

export const LEARNING_GOALS = ["long_term", "until_exam", "reference"] as const;
export type LearningGoal = (typeof LEARNING_GOALS)[number];

/** How many terms of a module have which goal; `unassigned` until the learner chooses. */
export type GoalCounts = Record<LearningGoal | "unassigned", number>;

export interface ModuleSummary {
  id: string;
  name: string;
  semester: string | null;
  lecturer: string | null;
  /** Calendar date of the exam (YYYY-MM-DD). */
  examDate: string | null;
  archivedAt: string | null;
  /** Top-level outline nodes (chapters). */
  chapterCount: number;
  goals: GoalCounts;
}

export interface ModuleTermDto {
  id: string;
  label: string;
  conceptId: string | null;
  /** Null until the learner chooses. */
  goal: LearningGoal | null;
}

export interface OutlineNodeDto {
  id: string;
  title: string;
  terms: ModuleTermDto[];
  children: OutlineNodeDto[];
}

export interface ModuleDetail extends ModuleSummary {
  outline: OutlineNodeDto[];
}

export interface ModuleInput {
  name: string;
  semester?: string | null;
  lecturer?: string | null;
  examDate?: string | null;
  /** Optional outline to start with, in the format of the outline import. */
  outline?: string;
}

export interface ModuleUpdate {
  name?: string;
  semester?: string | null;
  lecturer?: string | null;
  examDate?: string | null;
  archived?: boolean;
}

export type Move = "up" | "down";

export interface OutlineNodeInput {
  title: string;
  /** Null or omitted for a chapter. */
  parentId?: string | null;
}

export interface OutlineNodeUpdate {
  title?: string;
  move?: Move;
}

export interface TermInput {
  label: string;
}

export interface TermUpdate {
  label?: string;
  goal?: LearningGoal | null;
  move?: Move;
}

export interface ApiError {
  error: string;
}
