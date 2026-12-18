import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };

/**
 * The research flow end to end, on the fake model and fake web pages (SOKRA_FAKE_AI=1 in
 * playwright.config.ts): interview with brief and scope pushback, the run's progress, the notification.
 */
test("research a topic: interview, brief, research run, ready", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const topic = `Kubernetes ${Date.now() % 100_000}`;

  await page.goto("/modules");
  await page.getByRole("button", { name: en["modules.new"] }).first().click();
  await page.getByText(en["module.structure.research"]).click();
  await page.getByRole("textbox", { name: en["module.field.topic"] }).fill(topic);
  await page.getByRole("button", { name: en["research.begin"] }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(topic);

  const brief = page.getByTestId("research-brief");
  await expect(brief).toContainText(en["research.brief.filling"]);
  await expect(page.getByTestId("start-research")).toBeDisabled();

  const input = page.getByLabel(en["research.composer.label"]);
  await input.fill("I use Git and Bash every day. I want to run my own cluster at work.");
  await input.press("Enter");
  // The brief fills in: what the learner knows, the goal; the agent asks for the depth.
  await expect(brief).toContainText("Git");
  await expect(brief).toContainText("run my own cluster");
  await page.getByRole("button", { name: new RegExp(en["research.depth.working"]) }).click();

  // Too much for one module: pushback and a proposed first module.
  await expect(page.getByText(en["research.pushback.title"])).toBeVisible();
  await expect(brief).toContainText(en["research.depth.working"]);
  await page.getByRole("button", { name: new RegExp(`Start with ${topic} foundations`) }).click();
  await expect(brief).toContainText(en["research.brief.complete"]);
  await expect(brief).toContainText("4–5 chapters");

  await page.getByTestId("start-research").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Researching ${topic} foundations`);
  await expect(page.getByText(en["research.leave"])).toBeVisible();
  // Researchers appear with their activity, sources come in with trust badges.
  await expect(page.getByTestId("research-agent").first()).toBeVisible();
  await expect(page.getByTestId("research-source").first()).toBeVisible({ timeout: 30_000 });

  // Done: the plan at a glance, rejected listicles in the feed.
  await expect(page.getByTestId("research-plan")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${topic} foundations`);
  await expect(page.getByTestId("research-plan")).toContainText("Core ideas fundamentals");
  await expect(page.locator('[data-testid="research-source"][data-kept="false"]').first()).toContainText(
    en["research.source.rejected"],
  );
  expect(errors).toEqual([]);
});
