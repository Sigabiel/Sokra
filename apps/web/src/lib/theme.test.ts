import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import tokens from "../../../../docs/design-system/tokens.json" with { type: "json" };
import { manifestHref, parsePreference, resolveTheme, THEME_KEY } from "./theme.ts";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

describe("theme", () => {
  it("follows the system until the learner picks a theme", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("reads anything unknown as system", () => {
    expect(parsePreference(null)).toBe("system");
    expect(parsePreference("sepia")).toBe("system");
    expect(parsePreference("dark")).toBe("dark");
  });

  it("index.html uses the same storage key and the surface tokens", () => {
    expect(html).toContain(`localStorage.getItem("${THEME_KEY}")`);
    const surface = tokens.color.tokens.find((token) => token.name === "surface")?.value;
    expect(html).toContain(`content="${surface?.light}" media="(prefers-color-scheme: light)"`);
    expect(html).toContain(`content="${surface?.dark}" media="(prefers-color-scheme: dark)"`);
  });

  it("has a manifest per picked theme, equal but for the colors", () => {
    const manifest = (preference: "system" | "light" | "dark") =>
      JSON.parse(readFileSync(new URL(`../../public${manifestHref(preference)}`, import.meta.url), "utf8"));
    const surface = tokens.color.tokens.find((token) => token.name === "surface")?.value;
    const base = manifest("system");
    expect(base).not.toHaveProperty("theme_color");
    for (const theme of ["light", "dark"] as const)
      expect(manifest(theme)).toEqual({
        ...base,
        background_color: surface?.[theme],
        theme_color: surface?.[theme],
      });
  });
});

/** WCAG contrast of two hex colors. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Text on its backgrounds, as the tokens' usage notes and the README promise. */
const TEXT: [string, string[]][] = [
  ["ink", ["surface", "surface-raised", "surface-sunken", "accent-soft", "live-soft", "streak-soft"]],
  ["ink", ["freeze-soft", "concept-soft", "diff-add", "diff-remove"]],
  ["ink-muted", ["surface", "surface-raised", "surface-sunken"]],
  ["accent", ["surface", "surface-raised"]],
  ["on-accent", ["accent"]],
  ["on-live", ["live"]],
  ["concept", ["surface", "surface-raised", "concept-soft"]],
  ["streak-ink", ["surface", "streak-soft"]],
  ["freeze-ink", ["surface", "freeze-soft"]],
  ["rate-again", ["surface", "surface-raised"]],
  ["rate-hard", ["surface", "surface-raised"]],
  ["rate-good", ["surface", "surface-raised"]],
  ["rate-easy", ["surface", "surface-raised"]],
];

describe.each(["light", "dark"] as const)("contrast in the %s theme", (theme) => {
  const color = (name: string) =>
    tokens.color.tokens.find((token) => token.name === name)?.value[theme] ?? "";

  it.each(TEXT)("%s is readable", (text, backgrounds) => {
    for (const background of backgrounds)
      expect(contrast(color(text), color(background)), `${text} on ${background}`).toBeGreaterThanOrEqual(
        4.5,
      );
  });

  it("control borders reach 3:1", () => {
    for (const background of ["surface", "surface-raised"])
      expect(contrast(color("line-strong"), color(background)), background).toBeGreaterThanOrEqual(3);
  });
});
