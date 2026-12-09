import { expect, test } from "@playwright/test";
import de from "../src/i18n/locales/de.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };

/** Every view from docs/mockups, with the path and the message key of its title. */
const VIEWS = [
  { path: "/", title: "view.hub.title" },
  { path: "/modules", title: "view.modules.title" },
  { path: "/modules/example", title: "view.module.title" },
  { path: "/sessions", title: "view.session.title" },
  { path: "/flashcards", title: "view.flashcards.title" },
  { path: "/flashcards/edit", title: "view.editCards.title" },
  { path: "/concepts", title: "view.concepts.title" },
  { path: "/material", title: "view.material.title" },
  { path: "/settings", title: "view.settings.title" },
] as const;

const CATALOGS = { en, de } as const;

for (const [locale, messages] of Object.entries(CATALOGS)) {
  test.describe(`locale ${locale}`, () => {
    test.use({ locale: locale === "de" ? "de-DE" : "en-US" });

    for (const view of VIEWS) {
      test(`${view.path} renders without errors`, async ({ page }) => {
        const errors: string[] = [];
        page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
        page.on("pageerror", (err) => errors.push(err.message));

        await page.goto(view.path);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(messages[view.title]);
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByTestId("server-status")).toHaveText(messages["status.serverOk"]);
        expect(errors).toEqual([]);
      });
    }
  });
}

test("the sidebar reaches every main view", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("complementary").or(page.locator("[data-sidebar=sidebar]"));
  for (const [label, title] of [
    ["nav.modules", "view.modules.title"],
    ["nav.sessions", "view.session.title"],
    ["nav.flashcards", "view.flashcards.title"],
    ["nav.concepts", "view.concepts.title"],
    ["nav.material", "view.material.title"],
    ["nav.settings", "view.settings.title"],
    ["nav.hub", "view.hub.title"],
  ] as const) {
    await nav.getByRole("link", { name: en[label], exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(en[title]);
    await expect(nav.getByRole("link", { name: en[label], exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }
});

test("switching the language in Settings applies immediately and persists", async ({ page }) => {
  await page.goto("/settings");
  await page.getByLabel(en["settings.language.label"]).click();
  await page.getByRole("option", { name: "Deutsch" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(de["view.settings.title"]);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(de["view.settings.title"]);
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
});
