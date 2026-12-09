/** Response shapes of the local API. Dates are ISO 8601 strings. */

export type LearningGoal = "long_term" | "until_exam" | "reference";

export interface ModuleSummary {
  id: string;
  name: string;
  semester: string | null;
  examDate: string | null;
  archivedAt: string | null;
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

export interface ApiError {
  error: string;
}
