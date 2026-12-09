import { expect, test } from "@playwright/test";
import de from "../src/i18n/locales/de.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };

/** ID of the example module from apps/server/src/seed.ts, seeded into the e2e database. */
const EXAMPLE_MODULE_ID = "019b0000-0000-7000-8000-000000000001";

/** Every view from docs/mockups, with the path and the message key (or literal text) of its title. */
const VIEWS: { path: string; title: keyof typeof en | { text: string } }[] = [
  { path: "/", title: "view.hub.title" },
  { path: "/modules", title: "view.modules.title" },
  { path: `/modules/${EXAMPLE_MODULE_ID}`, title: { text: "Analysis II" } },
  { path: "/sessions", title: "view.session.title" },
  { path: "/flashcards", title: "view.flashcards.title" },
  { path: "/flashcards/edit", title: "view.editCards.title" },
  { path: "/concepts", title: "view.concepts.title" },
  { path: "/material", title: "view.material.title" },
  { path: "/settings", title: "view.settings.title" },
];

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
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          typeof view.title === "string" ? messages[view.title] : view.title.text,
        );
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

test("the sidebar lists modules from the database", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Analysis II" }).click();
  await expect(page).toHaveURL(new RegExp(`/modules/${EXAMPLE_MODULE_ID}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Analysis II");
});

test("an unknown module shows a not-found message", async ({ page }) => {
  await page.goto("/modules/019b0000-0000-7000-8000-00000000dead");
  await expect(page.getByText(en["view.module.notFound"])).toBeVisible();
});

test("providers are connected through the dialog behind the dashed card", async ({ page }) => {
  await page.goto("/settings");
  await page.getByTestId("provider-add").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText(en["provider.add.title"]);

  await dialog.getByLabel(en["provider.add.search"]).fill("cloud");
  await expect(dialog.getByRole("button", { name: /Google Gemini/ })).toHaveCount(0);
  await dialog.getByRole("button", { name: /Ollama Cloud/ }).click();
  await expect(dialog.getByRole("heading")).toHaveText("Connect Ollama Cloud");
  await expect(dialog.getByLabel(en["provider.dialog.apiKey"])).toBeVisible();

  await dialog.getByRole("button", { name: en["provider.dialog.back"] }).click();
  await expect(dialog.getByRole("heading")).toHaveText(en["provider.add.title"]);
});
