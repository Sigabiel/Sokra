import type { GoalCounts, LearningGoal, ModuleDetail } from "@sokra/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useIntl } from "react-intl";
import { useT } from "@/i18n/LocaleProvider.tsx";
import { cn } from "@/lib/utils.ts";

/** Goal order everywhere in the UI, as in the mockup. */
export const GOALS: LearningGoal[] = ["long_term", "until_exam", "reference"];

const GOAL_DOT: Record<LearningGoal | "unassigned", string> = {
  long_term: "bg-primary",
  until_exam: "bg-muted-foreground",
  reference: "border border-muted-foreground",
  unassigned: "border border-dashed border-muted-foreground",
};

export function GoalDot({ goal }: { goal: LearningGoal | "unassigned" }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", GOAL_DOT[goal])} />;
}

export const termCount = (goals: GoalCounts) =>
  goals.long_term + goals.until_exam + goals.reference + goals.unassigned;

/** Exam dates are calendar dates (YYYY-MM-DD); format them without shifting time zones. */
export function useExamFormat() {
  const intl = useIntl();
  const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
  return {
    short: (day: string) => intl.formatDate(toDate(day), { month: "short", day: "numeric", timeZone: "UTC" }),
    long: (day: string) =>
      intl.formatDate(toDate(day), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }),
    /** Whole days from today (local calendar) to the exam; negative once it is over. */
    daysUntil: (day: string, now = new Date()) => {
      const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
      return Math.round((toDate(day).getTime() - today) / 86_400_000);
    },
  };
}

/** The current and the next semester, as suggestions for the semester field. */
export function useSemesterSuggestions(now = new Date()) {
  const t = useT();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const winter = (start: number) =>
    t("semester.winter", { start: String(start), end: String(start + 1).slice(2) });
  const summer = (y: number) => t("semester.summer", { year: String(y) });
  if (month >= 10) return [winter(year), summer(year + 1)];
  if (month <= 3) return [winter(year - 1), summer(year)];
  return [summer(year), winter(year)];
}

/** Every outline and module edit answers with the whole module; keep both caches in step. */
export function useModuleMutation<V>(moduleId: string, fn: (vars: V) => Promise<ModuleDetail>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (module) => {
      queryClient.setQueryData(["module", moduleId], module);
      queryClient.invalidateQueries({ queryKey: ["modules"] });
      // A learning goal can add a definition card, and terms carry concepts.
      queryClient.invalidateQueries({ queryKey: ["cards"] });
      queryClient.invalidateQueries({ queryKey: ["concepts"] });
    },
  });
}
