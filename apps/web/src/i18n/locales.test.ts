import { parse } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import { catalogs, detectSystemLocale, resolveLocale, SOURCE_LOCALE, SUPPORTED_LOCALES } from "./locales.ts";

/** Names of the {arguments} a message uses, so translations cannot drop or rename them. */
function argumentNames(message: string): string[] {
  const names = new Set<string>();
  const walk = (elements: ReturnType<typeof parse>) => {
    for (const el of elements) {
      if ("value" in el && typeof el.value === "string" && el.type !== 0) names.add(el.value);
      if ("options" in el) for (const option of Object.values(el.options)) walk(option.value);
      if ("children" in el) walk(el.children);
    }
  };
  walk(parse(message));
  return [...names].sort();
}

const source = catalogs[SOURCE_LOCALE];

describe.each(SUPPORTED_LOCALES)("catalog %s", (locale) => {
  const catalog = catalogs[locale];

  it("has exactly the keys of the source catalog", () => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(source).sort());
  });

  it("has valid ICU messages with the same arguments as the source", () => {
    for (const [key, message] of Object.entries(catalog)) {
      expect(message.trim(), key).not.toBe("");
      expect(argumentNames(message), key).toEqual(argumentNames(source[key as keyof typeof source]));
    }
  });
});

describe("locale detection", () => {
  it("matches the base language", () => {
    expect(detectSystemLocale(["de-AT", "en-US"])).toBe("de");
  });

  it("falls back to English for unsupported languages", () => {
    expect(detectSystemLocale(["fr-FR", "ja"])).toBe("en");
  });

  it("lets a fixed preference win over the system", () => {
    expect(resolveLocale("en", ["de-DE"])).toBe("en");
    expect(resolveLocale("system", ["de-DE"])).toBe("de");
  });
});
