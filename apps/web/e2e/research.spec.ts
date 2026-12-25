import { expect, test } from "@playwright/test";
import en from "../src/i18n/locales/en.json" with { type: "json" };

/**
 * The research flow end to end, on the fake model and fake web pages (SOKRA_FAKE_AI=1 in
 * playwright.config.ts): interview with brief and scope pushback, the run's progress, reviewing the
 * plan and creating the module from it.
 */
test("research a topic: interview, brief, research run, review, create the module", async ({ page }) => {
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

  // Done: the plan waits for review; the research itself (plan at a glance, rejected listicles in
  // the feed) stays one click away.
  await expect(page.getByTestId("research-review")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: en["research.review.showResearch"] }).click();
  await expect(page.getByTestId("research-plan")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${topic} foundations`);
  await expect(page.getByTestId("research-plan")).toContainText("Core ideas fundamentals");
  await expect(page.locator('[data-testid="research-source"][data-kept="false"]').first()).toContainText(
    en["research.source.rejected"],
  );
  await page.getByRole("button", { name: en["research.review"] }).click();

  // Review: chapters with concepts and sources; what the learner said they know is pre-marked.
  const review = page.getByTestId("research-review");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en["research.review"]);
  const chapters = review.getByTestId("review-chapter");
  await expect(chapters).toHaveCount(5);
  await expect(chapters.last()).toContainText(en["research.review.knownChapter"]);
  await chapters.last().click();
  await expect(review.getByTestId("review-concept").filter({ hasText: "Git" })).toHaveAttribute(
    "data-known",
    "true",
  );

  // A source opens its saved copy with the quote highlighted.
  await chapters.first().click();
  const concepts = review.getByTestId("review-concept");
  await expect(concepts.first()).toContainText("Core ideas fundamentals");
  await concepts.first().getByTestId("source-chip").first().click();
  await expect(page.getByTestId("web-page")).toBeVisible();
  await page.keyboard.press("Escape");

  // Learn it anyway and back; then the learner knows every concept, so no cards get scheduled
  // (other e2e tests count due cards).
  await concepts.first().getByRole("button", { name: en["research.review.knowThis"] }).click();
  await expect(concepts.first()).toHaveAttribute("data-known", "true");
  await concepts.first().getByRole("button", { name: en["research.review.learnAnyway"] }).click();
  await expect(concepts.first()).toHaveAttribute("data-known", "false");
  // Rename a chapter and move it up.
  await review.getByRole("button", { name: "Actions for Tools and setup" }).click();
  await page.getByRole("menuitem", { name: en["outline.rename"] }).click();
  await review.getByLabel(en["research.review.chapterName"]).fill("Tooling");
  await review.getByLabel(en["research.review.chapterName"]).press("Enter");
  await review.getByRole("button", { name: "Actions for Tooling" }).click();
  await page.getByRole("menuitem", { name: en["outline.moveUp"] }).click();
  await expect(chapters.first()).toContainText("Tooling");
  const knowThis = review.getByRole("button", { name: en["research.review.knowThis"] });
  for (let i = 0; i < 5; i++) {
    await chapters.nth(i).click();
    await expect(review.getByRole("heading", { level: 2 })).toContainText(`${i + 1} · `);
    while ((await knowThis.count()) > 0) await knowThis.first().click();
    await expect(knowThis).toHaveCount(0);
  }
  const counts = page.getByTestId("review-counts");
  await expect(counts).toContainText(`${en["research.review.count.chapters"]}5`);
  await expect(counts).toContainText(`${en["research.review.count.concepts"]}14`);
  await expect(counts).toContainText(`${en["research.review.count.known"]}14`);

  // Create module: the module with its chapters, concepts and sources.
  await page.getByTestId("create-module").click();
  await expect(page).toHaveURL(/\/modules\//);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(`${topic} foundations`);
  const outline = page.getByTestId("chapter");
  await expect(outline).toHaveCount(5);
  await expect(outline.first()).toContainText("Tooling");
  await expect(outline.nth(1)).toContainText("Core ideas fundamentals");
  await expect(
    outline.nth(1).getByTestId("chapter-sources").getByTestId("source-chip").first(),
  ).toBeVisible();
  await expect(outline.last()).toContainText("Git");
  await expect(outline.last()).toContainText(en["outline.known"]);
  await expect(page.getByTestId("research-panel")).toBeVisible();
  await expect(page.getByTestId("module-research-link")).toHaveText(en["module.research.plan"]);

  // The concept shows its sources with the quote; opening one highlights it in the saved copy.
  const moduleId = page.url().split("/modules/")[1] ?? "";
  await page.goto(`/concepts?moduleId=${moduleId}&q=${encodeURIComponent("Core ideas fundamentals")}`);
  const sources = page.getByTestId("concept-sources").first();
  await expect(sources.locator('q[data-quote="true"]').first()).toBeVisible();
  await sources.getByRole("listitem").first().getByRole("button").first().click();
  await expect(page.getByTestId("web-page")).toBeVisible();
  expect(errors).toEqual([]);
});

/**
 * A humanities topic on the fake web: pages from sites no trust list knows, an outline that renames
 * and forgets concepts, source hunters, and a concept dropped for too few sources that the learner
 * keeps anyway (marked weakly sourced in the review, the module and the Concepts view).
 */
test("humanities research: source hunt, dropped concepts, keep anyway", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const topic = `Philosophy basics ${Date.now() % 100_000}`;

  // The interview is covered above; this run starts from a brief set through the API.
  await page.goto("/modules");
  const created = await page.request.post("/api/research", { data: { topic } });
  const { id } = (await created.json()) as { id: string };
  await page.request.patch(`/api/research/${id}/brief`, {
    data: { goal: "Argue carefully", depth: "working", inScope: ["Ethics", "Epistemology"] },
  });
  expect((await page.request.post(`/api/research/${id}/start`, { data: {} })).ok()).toBe(true);
  await page.goto(`/research/${id}`);

  const review = page.getByTestId("research-review");
  await expect(review).toBeVisible({ timeout: 60_000 });
  // The research shows the source hunters next to the other agents.
  await page.getByRole("button", { name: en["research.review.showResearch"] }).click();
  await expect(page.getByTestId("research-hunters").getByTestId("research-agent")).toHaveCount(3);
  await page.getByRole("button", { name: en["research.review"] }).click();

  const chapters = review.getByTestId("review-chapter");
  await expect(chapters).toHaveCount(3);
  const counts = page.getByTestId("review-counts");
  await expect(counts).toContainText(`${en["research.review.count.concepts"]}7`);

  // Left out for too few sources, with a translated reason, its sources and "Keep anyway".
  const dropped = review.getByTestId("review-dropped");
  await dropped.locator("summary").click();
  const pitfalls = dropped.getByTestId("review-dropped-concept").filter({ hasText: "Ethics pitfalls" });
  await expect(pitfalls).toContainText(en["research.review.dropReason.few_sources"]);
  await expect(pitfalls.getByTestId("source-chip").first()).toBeVisible();
  await pitfalls
    .getByRole("button", { name: en["research.review.keepAnywayLabel"].replace("{name}", "Ethics pitfalls") })
    .click();
  await expect(pitfalls).toHaveCount(0);
  await expect(chapters.first()).toHaveAttribute("aria-current", "true");
  const kept = review.getByTestId("review-concept").filter({ hasText: "Ethics pitfalls" });
  await expect(kept.getByTestId("weak-badge")).toHaveText(en["research.review.weakBadge"]);
  await expect(counts).toContainText(`${en["research.review.count.concepts"]}8`);

  await page.getByTestId("create-module").click();
  await expect(page).toHaveURL(/\/modules\//);
  const first = page.getByTestId("chapter").first();
  await expect(first).toContainText("Ethics pitfalls");
  await expect(first.getByTestId("weak-badge")).toHaveText(en["module.term.weak"]);

  const moduleId = page.url().split("/modules/")[1] ?? "";
  await page.goto(`/concepts?moduleId=${moduleId}&q=${encodeURIComponent("Ethics pitfalls")}`);
  await expect(page.getByTestId("concept-context").getByTestId("weak-badge")).toBeVisible();
  expect(errors).toEqual([]);
});
