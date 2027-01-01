import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import de from "../src/i18n/locales/de.json" with { type: "json" };
import en from "../src/i18n/locales/en.json" with { type: "json" };

/** ID of the example module from apps/server/src/seed.ts, seeded into the e2e database. */
const EXAMPLE_MODULE_ID = "019b0000-0000-7000-8000-000000000001";
/** The example research interview from the same seed. */
const EXAMPLE_RESEARCH_ID = "019b0000-0000-7000-8000-000000000002";
/** The example research module that unlocks concepts, and its lecture on chapter 2 (same seed). */
const EXAMPLE_LECTURE_MODULE_ID = "019b0000-0000-7000-8000-000000000003";
const EXAMPLE_LECTURE_ID = "019b0000-0000-7000-8000-000000000004";

/**
 * The hub's title with the seeded definition card due: the "one" branch. The example module's
 * "Gradient ∇f" is learned long-term, so it gets a definition card when the server starts.
 */
const oneDue = (messages: typeof en) =>
  (/one \{([^}]*)\}/.exec(messages["hub.greeting"])?.[1] ?? "").replace("#", "1");

/** Every view from docs/mockups, with the path and the message key (or literal text) of its title. */
const VIEWS: { path: string; title: keyof typeof en | { text: string } | ((m: typeof en) => string) }[] = [
  { path: "/", title: oneDue },
  { path: "/modules", title: "view.modules.title" },
  { path: `/modules/${EXAMPLE_MODULE_ID}`, title: { text: "Analysis II" } },
  { path: `/research/${EXAMPLE_RESEARCH_ID}`, title: { text: "DevOps" } },
  { path: `/modules/${EXAMPLE_LECTURE_MODULE_ID}`, title: { text: "DevOps foundations" } },
  { path: `/sessions/${EXAMPLE_LECTURE_ID}`, title: { text: "2 Containers" } },
  { path: "/sessions", title: "view.session.title" },
  { path: "/flashcards", title: "view.flashcards.title" },
  { path: "/flashcards/edit", title: "view.editCards.title" },
  { path: "/flashcards/review", title: "review.title" },
  { path: "/concepts", title: "view.concepts.title" },
  { path: "/material", title: "view.material.title" },
  { path: "/progress", title: "view.progress.title" },
  { path: "/settings", title: "view.settings.title" },
  { path: "/more", title: "view.more.title" },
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
          typeof view.title === "string"
            ? messages[view.title]
            : typeof view.title === "function"
              ? view.title(messages)
              : view.title.text,
        );
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.getByTestId("server-status")).toHaveText(messages["status.serverOk"]);
        expect(errors).toEqual([]);
      });
    }
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  for (const view of VIEWS) {
    test(`${view.path} fits the screen and shows the tab bar`, async ({ page }) => {
      await page.goto(view.path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        typeof view.title === "string"
          ? en[view.title]
          : typeof view.title === "function"
            ? view.title(en)
            : view.title.text,
      );
      const tabs = page.getByRole("navigation", { name: en["nav.tabs"] });
      // Review and a session are focus views: no tab bar.
      const focus = view.path === "/flashcards/review" || view.path.startsWith("/sessions/");
      await expect(tabs).toHaveCount(focus ? 0 : 1);
      // Nothing scrolls sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  }

  test("the tab bar and More reach every main view", async ({ page }) => {
    await page.goto("/");
    const tabs = page.getByRole("navigation", { name: en["nav.tabs"] });
    for (const [label, title] of [
      ["nav.modules", "view.modules.title"],
      ["nav.sessions", "view.session.title"],
      ["nav.tab.flashcards", "view.flashcards.title"],
      ["nav.more", "view.more.title"],
    ] as const) {
      await tabs.getByRole("link", { name: en[label] }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(en[title]);
      await expect(tabs.getByRole("link", { name: en[label] })).toHaveAttribute("aria-current", "page");
    }
    for (const [label, title] of [
      ["nav.concepts", "view.concepts.title"],
      ["nav.material", "view.material.title"],
      ["nav.progress", "view.progress.title"],
      ["nav.settings", "view.settings.title"],
    ] as const) {
      await page.goto("/more");
      // The row's name also holds its note ("3 concepts") once that has loaded, so match the start only.
      await page
        .getByRole("main")
        .getByRole("link", { name: new RegExp(`^${en[label]}\\b`) })
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(en[title]);
      await expect(tabs.getByRole("link", { name: en["nav.more"] })).toHaveAttribute("aria-current", "page");
    }
  });
});

test("the sidebar reaches every main view", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("complementary").or(page.locator("[data-sidebar=sidebar]"));
  for (const [label, title] of [
    ["nav.modules", "view.modules.title"],
    ["nav.sessions", "view.session.title"],
    ["nav.flashcards", "view.flashcards.title"],
    ["nav.concepts", "view.concepts.title"],
    ["nav.material", "view.material.title"],
    ["nav.progress", "view.progress.title"],
    ["nav.settings", "view.settings.title"],
    ["nav.hub", null],
  ] as const) {
    await nav.getByRole("link", { name: en[label], exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title ? en[title] : oneDue(en));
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
  await page
    .locator("[data-sidebar=sidebar]")
    .getByRole("link", { name: /^Analysis II/ })
    .click();
  await expect(page).toHaveURL(new RegExp(`/modules/${EXAMPLE_MODULE_ID}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Analysis II");
});

test("a newer release shows an update notice in the sidebar", async ({ page }) => {
  await expect(page.getByTestId("update-notice")).toHaveCount(0);
  await page.route("**/api/updates", (route) =>
    route.fulfill({
      json: {
        current: "0.1.0",
        latest: "0.2.0",
        available: true,
        url: "https://github.com/Sigabiel/Sokra/releases/tag/v0.2.0",
        install: "script",
      },
    }),
  );
  await page.goto("/");
  const notice = page.getByTestId("update-notice");
  await expect(notice).toContainText("0.2.0");
  await expect(notice).toContainText("sokra update");
  await expect(notice.getByRole("link")).toHaveAttribute("href", /releases\/tag\/v0\.2\.0$/);
});

test("the app is installable: manifest, icons and service worker", async ({ page, request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ name: "Sokra", start_url: "/", display: "standalone" });
  for (const icon of manifest.icons as { src: string }[]) {
    expect((await request.get(icon.src)).headers()["content-type"]).toBe("image/png");
  }
  await page.goto("/");
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe("/");
});

test("the manifest follows the picked theme from the first load", async ({ page }) => {
  const manifest = page.locator('link[rel="manifest"]');
  await page.goto("/");
  await expect(manifest).toHaveAttribute("href", "/manifest.webmanifest");
  await page.evaluate(() => localStorage.setItem("sokra.theme", "dark"));
  await page.reload();
  await expect(manifest).toHaveAttribute("href", "/manifest-dark.webmanifest");
});

test("the browser's install offer appears in the sidebar and opens its dialog", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("app-notice")).toHaveCount(0);
  // Chrome fires beforeinstallprompt only when its install criteria and heuristics are met.
  await page.evaluate(() => {
    const event = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => {
        (window as Window & { prompted?: boolean }).prompted = true;
      },
      userChoice: Promise.resolve({ outcome: "dismissed" }),
    });
    window.dispatchEvent(event);
  });
  const notice = page.getByTestId("app-notice");
  await expect(notice).toContainText(en["appNotice.install"]);
  await notice.getByRole("button", { name: en["appNotice.installButton"] }).click();
  await expect
    .poll(() => page.evaluate(() => (window as Window & { prompted?: boolean }).prompted))
    .toBe(true);
});

test("the installed app offers reminders in the sidebar and shows its state in Settings", async ({
  page,
}) => {
  // Headless Chromium opens installed apps as tabs and denies notifications: report display-mode
  // standalone as the app window does, and permission not yet asked.
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "default" });
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const list = matchMedia(query);
      if (query.includes("display-mode: standalone")) Object.defineProperty(list, "matches", { value: true });
      return list;
    };
  });
  await page.goto("/");
  await expect(page.getByTestId("app-notice")).toContainText(en["appNotice.reminders"]);
  await page.goto("/settings#app");
  await expect(page.getByTestId("install-state")).toHaveText(en["settings.app.installed"]);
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

test("a module is created with a pasted outline, edited, archived and deleted", async ({ page }) => {
  const name = `Numerical Methods ${Date.now()}`;
  await page.goto("/modules");
  await page.getByRole("button", { name: en["modules.new"] }).first().click();
  await page.getByLabel(en["module.field.name"], { exact: true }).fill(name);
  await page.getByLabel(en["module.field.examDate"]).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /20(th)?, \d{4}/ })
    .click();
  await expect(page.getByLabel(en["module.field.examDate"])).toContainText("20");
  await page.getByText(en["module.structure.paste"]).click();
  await page
    .getByLabel(en["outline.paste.label"], { exact: true })
    .fill("1 Floating point\n- Machine epsilon\n2 Linear systems\n2.1 LU decomposition\n- Pivoting");
  await page.getByRole("button", { name: en["modules.create"] }).click();

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
  await expect(page.getByTestId("chapter")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "2.1 LU decomposition" })).toBeVisible();

  // Learning goal and a new term survive a reload.
  await page
    .getByRole("radiogroup", { name: "Learning goal for Pivoting" })
    .getByText(en["goal.long_term.label"])
    .click();
  await page.getByRole("button", { name: "Actions for Floating point" }).click();
  await page.getByRole("menuitem", { name: en["outline.addTerm"] }).click();
  await page.getByLabel(en["outline.termName"]).fill("Rounding error");
  await page.getByRole("button", { name: en["common.add"], exact: true }).click();
  await expect(page.getByText("Rounding error")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Rounding error")).toBeVisible();
  await expect(
    page
      .getByRole("radiogroup", { name: "Learning goal for Pivoting" })
      .getByRole("radio", { checked: true }),
  ).toHaveText(en["goal.long_term.label"]);

  // Archive moves it out of the sidebar; delete removes it.
  await page.getByRole("button", { name: en["module.settings.open"] }).click();
  await page.getByRole("button", { name: en["module.settings.archive"] }).click();
  await expect(page.getByText(en["module.archivedBadge"])).toBeVisible();
  await expect(page.getByRole("navigation", { name: en["nav.label"] }).getByText(name)).toHaveCount(0);

  await page.getByRole("button", { name: en["module.settings.open"] }).click();
  await page.getByRole("button", { name: en["module.settings.delete"] }).click();
  await page.getByRole("button", { name: en["module.delete.confirm"] }).click();
  await expect(page).toHaveURL(/\/modules$/);
  await expect(page.getByText(name)).toHaveCount(0);
});

const fixture = (name: string) => new URL(`../../server/src/test/fixtures/${name}`, import.meta.url).pathname;

test("an uploaded PDF is indexed into sections and found by search", async ({ page }) => {
  await page.goto("/material");
  await page.getByTestId("upload-input").setInputFiles(fixture("notes.pdf"));
  // No module is filtered, so Sokra asks where the file belongs.
  await page.getByRole("dialog").getByRole("button", { name: en["material.upload.start"] }).click();

  const row = page.getByTestId("document-row").filter({ hasText: "notes" });
  await expect(row.getByText(en["material.status.ready"])).toBeVisible({ timeout: 30_000 });
  await row.getByText("notes").click();
  await expect(page.getByTestId("section").first()).toBeVisible();

  // The word is in no name, but inside the document.
  await page.getByLabel(en["material.search.placeholder"]).fill("steepest");
  await expect(page.getByText(en["material.noMatch"])).toBeVisible();
  await page.getByRole("button", { name: en["material.passages.show"] }).click();
  await expect(page.getByTestId("search-hit").first()).toContainText("steepest");
});

test("documents are filtered, sorted, moved and deleted together", async ({ page, request, baseURL }) => {
  const upload = (file: string, name: string) =>
    request.post(`/api/documents?name=${encodeURIComponent(name)}`, {
      data: readFileSync(fixture(file)),
      headers: { "content-type": "application/pdf", origin: baseURL ?? "" },
    });
  await upload("slides.pdf", "Filter sheet 10.pdf");
  await upload("deck.pdf", "Filter sheet 9.pdf");
  await page.goto("/material");
  const rows = page.getByTestId("document-row");
  await page.getByLabel(en["material.search.placeholder"]).fill("sheet filter");
  await expect(rows).toHaveCount(2);
  await expect(rows.getByText(en["material.status.ready"])).toHaveCount(2, { timeout: 30_000 });

  await page.getByRole("button", { name: en["material.column.name"], exact: true }).click();
  await expect(rows.first()).toContainText("Filter sheet 9");
  await expect(page).toHaveURL(/q=sheet/);
  await page.reload();
  await expect(rows.first()).toContainText("Filter sheet 9");

  // Arrow keys and Space select; the bar moves both into a module, which is a filter then.
  await rows.first().getByRole("button").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  const bar = page.getByRole("toolbar", { name: en["material.bulk.label"] });
  await bar.getByRole("combobox").click();
  await page.getByRole("option", { name: "Analysis II" }).click();
  await expect(bar).toHaveCount(0);
  await expect(rows.filter({ hasText: "Analysis II" })).toHaveCount(2);

  await page.getByRole("checkbox", { name: "Select all 2 documents" }).click();
  await bar.getByRole("button", { name: "Delete 2" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: en["material.delete"] }).click();
  await expect(rows).toHaveCount(0);
});

test("a long document list has pages and stays in place when a row opens", async ({
  page,
  request,
  baseURL,
}) => {
  const pdf = readFileSync(fixture("deck.pdf"));
  const ids: string[] = [];
  for (let i = 1; i <= 30; i++) {
    const response = await request.post(`/api/documents?name=Paged%20${i}.pdf`, {
      // The same file twice would be one document, so each gets its own last line.
      data: Buffer.concat([pdf, Buffer.from(`\n%${i}\n`)]),
      headers: { "content-type": "application/pdf", origin: baseURL ?? "" },
    });
    ids.push((await response.json()).id);
  }
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto("/material?q=paged&sort=name");
  const rows = page.getByTestId("document-row");
  await expect(rows).toHaveCount(25);
  const top = async (name: string) =>
    (await rows.filter({ hasText: new RegExp(`${name}(?!\\d)`) }).boundingBox())?.y ?? Number.NaN;
  const open = (name: string) => rows.getByRole("button", { name: new RegExp(`^${name} `) }).click();

  await rows.filter({ hasText: "Paged 20" }).scrollIntoViewIfNeeded();
  await open("Paged 18");
  await expect(page.getByTestId("document-details")).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  // The document above folds up; the clicked row must not move.
  await page.waitForTimeout(500);
  await rows.filter({ hasText: "Paged 20" }).scrollIntoViewIfNeeded();
  const before = await top("Paged 20");
  await open("Paged 20");
  await expect(page.getByTestId("document-details")).toHaveCount(1);
  await expect(page).toHaveURL(new RegExp(ids[19] ?? ""));
  await page.waitForTimeout(1000);
  expect(Math.abs((await top("Paged 20")) - before)).toBeLessThan(3);

  const pager = page.getByRole("navigation", { name: en["pager.label"] });
  await pager.getByRole("button", { name: en["pager.next"] }).click();
  await expect(rows).toHaveCount(5);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId("document-details")).toHaveCount(0);
  // The checkbox in the header takes this page; the bar offers all pages.
  await page.getByRole("checkbox", { name: "Select the 5 documents on this page" }).click();
  const bar = page.getByRole("toolbar", { name: en["material.bulk.label"] });
  await bar.getByRole("button", { name: "Select all 30" }).click();
  await expect(bar.getByRole("button", { name: "Delete 30" })).toBeVisible();
  // Another order starts on the first page again.
  await page.getByRole("button", { name: en["material.column.source"], exact: true }).click();
  await expect(rows).toHaveCount(25);
  await request.post("/api/documents/bulk", {
    data: { action: "delete", ids },
    headers: { origin: baseURL ?? "" },
  });
});

test("on a phone a document opens as its own page and Back returns to the list", async ({
  browser,
  request,
  baseURL,
}) => {
  await request.post("/api/documents?name=Phone%20sheet.pdf", {
    data: readFileSync(fixture("slides.pdf")),
    headers: { "content-type": "application/pdf", origin: baseURL ?? "" },
  });
  const context = await browser.newContext({
    baseURL,
    locale: "en-US",
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/material");
  await page.getByTestId("document-row").filter({ hasText: "Phone sheet" }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Phone sheet");
  await expect(page.getByTestId("document-details")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: en["nav.back"] }).tap();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en["view.material.title"]);
  await context.close();
});

test("a chapter opens a text session with its breadcrumb", async ({ page }) => {
  await page.goto(`/modules/${EXAMPLE_MODULE_ID}`);
  await page
    .getByTestId("chapter")
    .first()
    .getByRole("button", { name: /^Start a session on 1 / })
    .click();
  await expect(page).toHaveURL(/\/sessions\/[\w-]+$/);
  await expect(page.getByRole("navigation", { name: en["module.breadcrumb"] })).toContainText("Analysis II");
  // E2E runs in fake mode: the scripted model stands in for the chat model.
  await expect(page.getByLabel(en["session.message"], { exact: true })).toBeEnabled();
  // Without a voice model the microphone button says where to choose one.
  await page.getByRole("button", { name: en["session.voice.start"] }).click();
  await expect(page.getByText(en["session.voice.noModel"])).toBeVisible();

  await page.goto("/sessions");
  await expect(page.getByTestId("session-row").first()).toContainText("Analysis II");
});

test("a sent message shows at once and the answer builds up word by word", async ({ page }) => {
  await page.goto(`/modules/${EXAMPLE_MODULE_ID}`);
  await page
    .getByTestId("chapter")
    .first()
    .getByRole("button", { name: /^Start a session on 1 / })
    .click();
  const input = page.getByLabel(en["session.message"], { exact: true });
  await expect(input).toBeEnabled();
  // Hold the request back: the message has to show before the server answers.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/sessions/*/messages", async (route) => {
    await held;
    await route.continue();
  });
  await input.click();
  await page.keyboard.type("What is a sequence?");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("message-user")).toHaveText(/What is a sequence\?/);
  const pending = page.getByTestId("message-pending");
  await expect(pending).toBeVisible();

  await page.evaluate(() => {
    const lengths = new Set<number>();
    Object.assign(window, { lengths });
    new MutationObserver(() => {
      const text = document.querySelector('[data-testid="message-pending"]')?.textContent;
      if (text) lengths.add(text.length);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  release();
  await expect(page.getByTestId("message-tutor")).toHaveCount(1);
  await expect(pending).toHaveCount(0);
  await expect(page.getByTestId("message-user")).toHaveCount(1);
  const steps = await page.evaluate(() => (window as unknown as { lengths: Set<number> }).lengths.size);
  expect(steps).toBeGreaterThan(5);
});

test("a card is written by hand, reviewed with FSRS and deleted", async ({ page }) => {
  await page.goto(`/flashcards/edit?moduleId=${EXAMPLE_MODULE_ID}`);
  // The learned concept already has its definition card; delete it to start from an empty module.
  const definition = page.getByTestId("card-row");
  await expect(definition).toHaveCount(1);
  await expect(definition).toContainText("Gradient");
  await expect(definition).toContainText(en["editCards.definitionBadge"]);
  await definition.getByRole("checkbox").click();
  await page.getByRole("toolbar").getByRole("button", { name: "Delete 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: en["editCards.delete"] }).click();
  await expect(page.getByText(en["editCards.none"])).toBeVisible();

  await page.getByRole("button", { name: en["editCards.new"] }).click();
  await page.getByLabel(en["cards.front"]).fill("What does $\\nabla f$ point to?");
  await page.getByLabel(en["cards.back"]).fill("The direction of steepest ascent.");
  await page.getByRole("button", { name: en["editCards.create"] }).click();
  await expect(page.getByTestId("card-row")).toHaveCount(1);
  await expect(page.getByTestId("card-row")).toContainText(en["cards.state.new"]);

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("1 card is waiting today");
  await page.getByRole("link", { name: en["overview.startReview"] }).click();
  await expect(page.getByTestId("card-front").locator(".katex")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("card-back")).toHaveText("The direction of steepest ascent.");
  await page.keyboard.press("4");
  // The only due card reaches today's goal (fewer cards due than the daily goal): the streak moment shows.
  await expect(page.getByText(en["streak.goalReached"])).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("button", { name: /1 day streak/ })).toBeVisible();

  await page.goto(`/flashcards/edit?moduleId=${EXAMPLE_MODULE_ID}`);
  await expect(page.getByTestId("card-row")).toContainText(en["cards.state.review"]);
  await page.getByTestId("card-row").getByRole("button").click();
  await expect(page.getByTestId("card-editor")).toContainText(en["editCards.meta.history"]);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("card-editor")).toHaveCount(0);
  await page.getByTestId("card-row").getByRole("checkbox").click();
  await page.getByRole("toolbar").getByRole("button", { name: "Delete 1" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: en["editCards.delete"] }).click();
  await expect(page.getByText(en["editCards.none"])).toBeVisible();
});

test("the arrow keys walk into a formula and out on the other side", async ({ page }) => {
  await page.goto(`/flashcards/edit?moduleId=${EXAMPLE_MODULE_ID}`);
  await page.getByRole("button", { name: en["editCards.new"] }).click();
  const front = page.getByLabel(en["cards.front"]);
  const source = page.getByRole("textbox", { name: en["mathEditor.latex"] });
  const caret = () => source.evaluate((el: HTMLTextAreaElement) => el.selectionStart);
  await front.click();
  await page.keyboard.type("a $xy$b");
  await expect(front.getByTestId("math-node")).toBeVisible();
  // From the right: the cursor starts behind the source and leaves in front of the formula.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(source).toBeFocused();
  await expect.poll(caret).toBe(2);
  await page.keyboard.press("ArrowLeft");
  await expect(source).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(caret).toBe(0);
  await page.keyboard.press("ArrowLeft");
  await expect(source).toHaveCount(0);
  await expect(front).toBeFocused();
  await page.keyboard.type("L");
  await expect(front).toHaveText(/^a L.*b$/);
  // From the left: the cursor starts in front of the source and leaves behind the formula.
  await page.keyboard.press("ArrowRight");
  await expect(source).toBeFocused();
  await expect.poll(caret).toBe(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(source).toHaveCount(0);
  await expect(front).toBeFocused();
  await page.keyboard.type("R");
  await expect(front).toHaveText(/^a L.*Rb$/);
  // An empty formula disappears when the cursor leaves it.
  await page.keyboard.type("$$");
  await expect(source).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(source).toHaveCount(0);
  await expect(front.getByTestId("math-node")).toHaveCount(1);
  await page.keyboard.type("E");
  await expect(front).toHaveText(/^a L.*REb$/);
});

test("concepts: list with relations, graph with side panel, aliases edited", async ({ page }) => {
  // Filtered to the example module: research runs in research.spec.ts add concepts of their own.
  await page.goto(`/concepts?moduleId=${EXAMPLE_MODULE_ID}`);
  await expect(page.getByTestId("concept-name")).toHaveText("Gradient");
  await expect(page.getByText(en["concepts.noRelations"])).toBeVisible();
  await page.getByRole("button", { name: en["concepts.alias"], exact: true }).click();
  await page.getByLabel(en["concepts.newAlias"]).fill("grad f");
  await page.getByLabel(en["concepts.newAlias"]).press("Enter");
  await expect(page.getByRole("button", { name: "Remove alias grad f" })).toBeVisible();

  await page.getByRole("link", { name: en["concepts.tab.graph"], exact: true }).click();
  await page.getByTestId("graph-node").filter({ hasText: "Gradient" }).click();
  await expect(page.getByTestId("concept-panel")).toContainText("Gradient");
  await page.getByRole("button", { name: en["concepts.close"] }).click();
  // The panel slides out with its content still in place, then stays closed.
  await expect(page.getByTestId("concept-aside")).toHaveAttribute("data-state", "closed");

  await page
    .getByRole("navigation", { name: en["concepts.tabs"] })
    .getByRole("link", { name: en["concepts.tab.review"] })
    .click();
  await expect(page.getByText(en["concepts.review.empty"])).toBeVisible();
});

test("the theme follows the system until it is picked in Settings", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/settings");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html).toHaveAttribute("data-theme", "light");

  const theming = page.getByRole("radiogroup", { name: en["settings.theming.title"] });
  await theming.getByRole("radio", { name: en["settings.theming.dark"] }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(theming.getByRole("radio", { name: en["settings.theming.dark"] })).toBeChecked();

  await theming.getByRole("radio", { name: en["settings.theming.system"] }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
});
