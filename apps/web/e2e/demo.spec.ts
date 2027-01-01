import { expect, type Page, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };

/** The static demo (src/demo): the real app on sample data, without a server or a model. */

/** 11 or 12, depending on the time of day. */
const CARDS_DUE = /^1\d cards are waiting today$/;

const VIEWS = [
  ["/", CARDS_DUE],
  ["/modules", en["view.modules.title"]],
  ["/modules/analysis-2", "Analysis II"],
  ["/modules/machine-learning", "Machine Learning"],
  ["/modules/containers", "Containers from the ground up"],
  ["/research/research-containers", "Containers from the ground up"],
  ["/research/research-memory", en["research.review"]],
  ["/sessions", en["view.session.title"]],
  ["/sessions/s-gradient", "2.2 The gradient"],
  ["/sessions/s-lecture-images", "2 Images"],
  ["/flashcards", en["view.flashcards.title"]],
  ["/flashcards/edit", en["view.editCards.title"]],
  ["/flashcards/review", en["review.title"]],
  ["/concepts", en["view.concepts.title"]],
  ["/concepts?tab=graph", en["view.concepts.title"]],
  ["/material?doc=an-notes", en["view.material.title"]],
  ["/progress", en["view.progress.title"]],
  ["/settings", en["view.settings.title"]],
] as const;

const open = (page: Page, path: string) => page.goto(`/#${path}`);
const blocked = (page: Page) => page.getByRole("dialog", { name: en["demo.dialog.title"] });

// Purely English, whatever the visitor's browser speaks.
test.use({ locale: "de-DE" });

for (const [path, title] of VIEWS) {
  test(`${path} renders in English without a server`, async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (msg) => msg.type() === "error" && problems.push(msg.text()));
    page.on("pageerror", (err) => problems.push(err.message));
    page.on("request", (req) => new URL(req.url()).pathname.includes("/api/") && problems.push(req.url()));

    await open(page, path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    await expect(page.getByText(en["demo.bar.title"], { exact: true })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(blocked(page)).toBeHidden();
    expect(problems).toEqual([]);
  });
}

test("a new session opens, and any message is answered with the demo notice", async ({ page }) => {
  await open(page, "/sessions");
  await page.getByRole("button", { name: en["sessions.start"], exact: true }).click();
  await expect(page).toHaveURL(/#\/sessions\/session-/);
  await page.getByRole("textbox", { name: en["session.message"] }).fill("What is a gradient?");
  await page.getByRole("button", { name: en["session.send"], exact: true }).click();
  await expect(page.getByText("What is a gradient?")).toBeVisible();
  await expect(page.getByText("This is only a demo, so there is no AI behind this chat.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Get it on GitHub" })).toBeVisible();
});

test("reviews count, reach the daily goal and are gone after a reload", async ({ page }) => {
  await open(page, "/flashcards/review");
  for (let i = 0; i < 10; i++) {
    await page.getByRole("button", { name: en["review.reveal"] }).click();
    await page.locator('[data-rating="good"]').click();
    await expect(page.locator('[data-rating="good"]')).toBeHidden();
  }
  await expect(page.getByRole("dialog")).toContainText("30");
  await open(page, "/");
  await page.keyboard.press("Escape");
  // Two are left, plus new cards that come back within the day.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d cards are waiting today/);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(CARDS_DUE);
});

test("a card that comes due again during the review goes before the remaining cards", async ({ page }) => {
  await page.clock.install();
  await open(page, "/flashcards/review");
  const front = page.getByTestId("card-front");
  const rate = async (rating: string) => {
    const before = (await front.textContent()) ?? "";
    await page.getByRole("button", { name: en["review.reveal"] }).click();
    await page.locator(`[data-rating="${rating}"]`).click();
    await expect(front).not.toHaveText(before);
    return before;
  };
  const first = await rate("again");
  const second = await rate("easy");
  expect(second).not.toBe(first);
  await expect(front).not.toHaveText(first);
  // "Again" brings a card back after at most ten minutes.
  await page.clock.fastForward("11:00");
  await rate("easy");
  await expect(front).toHaveText(first);
});

test("the form for a new module opens, but nothing is created", async ({ page }) => {
  await open(page, "/modules");
  await page.getByRole("button", { name: en["modules.new"] }).click();
  await page.getByRole("textbox").first().fill("Quantum Mechanics");
  await page.getByRole("button", { name: en["modules.create"] }).click();
  await expect(blocked(page)).toBeVisible();
  await blocked(page).getByRole("button", { name: en["demo.dialog.close"] }).click();
  await expect(page.getByRole("link", { name: /Quantum Mechanics/ })).toHaveCount(0);
});

test("progress adds up another range, module and day", async ({ page }) => {
  // Late in the evening, so that both sessions of the last 24 hours fall on the preselected day.
  await page.clock.setFixedTime(new Date(new Date().setHours(23, 0, 0, 0)));
  await open(page, "/progress");
  const numbers = page.getByTestId("progress-numbers");
  const sentence = page.getByTestId("progress-sentence");
  await expect(sentence).toContainText("2 lectures");
  await expect(numbers.getByText(en["progress.cards"])).toBeVisible();

  await page.getByRole("button", { name: en["progress.range.7"], exact: true }).click();
  await expect(page).toHaveURL(/range=/);
  await expect(sentence).toContainText(en["progress.when.7"]);

  // The lecture on images was held within the last day.
  await expect(page.getByTestId("progress-day")).toContainText("Images");
  await page.getByTestId("progress-day").getByRole("link", { name: "Container image" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en["view.concepts.title"]);
  await page.goBack();

  await page.getByRole("button", { name: en["progress.showTable"] }).first().click();
  await expect(page.getByRole("columnheader", { name: en["progress.series.forgot"] })).toBeVisible();

  await page.getByRole("combobox", { name: en["progress.module"] }).click();
  await page.getByRole("option", { name: "Analysis II" }).click();
  await expect(page).toHaveURL(/moduleId=/);
  await expect(page.getByText(en["progress.lectures.none"])).toBeVisible();
});

test("progress shows what is still known by learning goal", async ({ page }) => {
  await open(page, "/progress");
  const panel = page.getByRole("region", { name: en["progress.memory.title"] });
  await expect(panel.getByRole("button", { name: en["goal.until_exam.label"] })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(panel.getByTestId("progress-fading").getByRole("link", { name: "Jacobian" })).toBeVisible();
  await panel.getByRole("button", { name: en["goal.long_term.label"] }).click();
  await expect(
    panel
      .getByTestId("progress-fading")
      .getByRole("link", { name: /^Gradient\b/ })
      .first(),
  ).toBeVisible();
});

test("a session can be compacted in the demo", async ({ page }) => {
  await open(page, "/sessions/s-gradient");
  await page.getByTestId("context-meter").click();
  await page.getByTestId("compact-now").click();
  await expect(page.getByTestId("compaction-card")).toContainText("This is only a demo.");
  await expect(page.getByTestId("session-details")).toHaveCount(0);
});
