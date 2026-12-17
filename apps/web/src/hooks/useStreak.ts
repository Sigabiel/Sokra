import { DEFAULT_STREAK_SETTINGS } from "@sokra/shared";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api.ts";

export const STREAK_KEY = ["streak"] as const;
export const STREAK_SETTINGS_KEY = ["settings", "streak"] as const;

/** The daily streak. Refetched when reviews change it (invalidate STREAK_KEY). */
export function useStreak() {
  return useQuery({ queryKey: STREAK_KEY, queryFn: api.streak });
}

export function useStreakSettings() {
  const q = useQuery({ queryKey: STREAK_SETTINGS_KEY, queryFn: api.streakSettings });
  return q.data ?? DEFAULT_STREAK_SETTINGS;
}

/** Remembers that a one-time moment (freeze used, milestone) was shown, per browser. */
export function seen(key: string): boolean {
  try {
    return localStorage.getItem(`sokra.streak.${key}`) === "1";
  } catch {
    return false;
  }
}
export function markSeen(key: string) {
  try {
    localStorage.setItem(`sokra.streak.${key}`, "1");
  } catch {
    // Private mode: the moment may show again, which is harmless.
  }
}
