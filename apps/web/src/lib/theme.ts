import { useSyncExternalStore } from "react";

/**
 * Light and dark theme (docs/design-system/README.md, Dark mode). The choice is stored per device, like the
 * language; "system" follows the operating system. The theme is `data-theme` on the root element, which
 * switches the tokens in tokens.css. index.html sets it once before the first paint with the same rule.
 */
export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

export const THEME_KEY = "sokra.theme";

export function resolveTheme(preference: ThemePreference, systemDark: boolean): Theme {
  if (preference !== "system") return preference;
  return systemDark ? "dark" : "light";
}

export function parsePreference(stored: string | null): ThemePreference {
  return stored === "light" || stored === "dark" ? stored : "system";
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");
const readPreference = () => parsePreference(localStorage.getItem(THEME_KEY));
const currentTheme = () => resolveTheme(readPreference(), systemDark().matches);

/**
 * Chrome on Android paints the installed app's navigation bar in the manifest's theme_color and ignores the
 * theme-color meta tags there. A manifest has one color for both themes, so "system" uses one without it
 * (the bar then follows the phone) and a picked theme has its own. Chrome takes changes over when it next
 * updates the installed app.
 */
export const manifestHref = (preference: ThemePreference) =>
  preference === "system" ? "/manifest.webmanifest" : `/manifest-${preference}.webmanifest`;

const listeners = new Set<() => void>();

function apply() {
  const root = document.documentElement;
  root.dataset.theme = currentTheme();
  // The browser's and the installed app's title bar take the page color.
  const surface = getComputedStyle(root).getPropertyValue("--surface").trim();
  if (surface)
    for (const meta of document.querySelectorAll('meta[name="theme-color"]'))
      meta.setAttribute("content", surface);
  // The demo has no manifest.
  document.querySelector('link[rel="manifest"]')?.setAttribute("href", manifestHref(readPreference()));
  for (const listener of listeners) listener();
}

/** Applies the stored theme and follows the operating system and other tabs. Called once at start. */
export function startTheme() {
  apply();
  systemDark().addEventListener("change", apply);
  window.addEventListener("storage", (event) => {
    if (event.key === THEME_KEY || event.key === null) apply();
  });
}

export function setThemePreference(preference: ThemePreference) {
  if (preference === "system") localStorage.removeItem(THEME_KEY);
  else localStorage.setItem(THEME_KEY, preference);
  apply();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The theme shown now. */
export const useTheme = () => useSyncExternalStore(subscribe, currentTheme);
export const useThemePreference = () => useSyncExternalStore(subscribe, readPreference);
/** What "system" stands for on this device now. */
export const useSystemTheme = () =>
  useSyncExternalStore(subscribe, () => resolveTheme("system", systemDark().matches));
