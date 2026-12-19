import { expect, type Page, test } from "@playwright/test";
import type { LecturePlan, SessionDetail } from "@sokra/shared";
import en from "../src/i18n/locales/en.json" with { type: "json" };

/**
 * Lectures end to end on the fake model (SOKRA_FAKE_AI=1): a research module, a lecture that asks
 * a check question and proposes unlocking with evidence and an improved definition card, the
 * progress bars, /deepen, and the pace notice with the forecast after several lectures in a day.
 * Runs after the other tests (playwright.config.ts), since unlocking puts cards due.
 */

const fill = (message: string, values: Record<string, string | number>) =>
  message.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

/** A research module from the fake interview and run, created with every concept not covered. */
async function researchModule(page: Page, topic: string) {
  await page.goto("/modules");
  await page.getByRole("button", { name: en["modules.new"] }).first().click();
  await page.getByText(en["module.structure.research"]).click();
  await page.getByRole("textbox", { name: en["module.field.topic"] }).fill(topic);
  await page.getByRole("button", { name: en["research.begin"] }).click();
  const input = page.getByLabel(en["research.composer.label"]);
  await input.fill("I want to run my own cluster at work.");
  await input.press("Enter");
  await page.getByRole("button", { name: new RegExp(en["research.depth.working"]) }).click();
  await page.getByRole("button", { name: new RegExp(`Start with ${topic} foundations`) }).click();
  await expect(page.getByTestId("research-brief")).toContainText(en["research.brief.complete"]);
  await page.getByTestId("start-research").click();
  await expect(page.getByTestId("research-review")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("create-module").click();
  await expect(page).toHaveURL(/\/modules\//);
}

/** Whether today's lectures already call for a pace notice (other runs on the same day count too). */
async function pace(page: Page, sessionId: string) {
  const res = await page.request.get(`/api/sessions/${sessionId}/lecture`);
  return ((await res.json()) as LecturePlan).pace;
}

/** Starts the lecture past whatever notice today's pace shows. */
async function begin(page: Page, sessionId: string) {
  const level = (await pace(page, sessionId)).level;
  await page
    .getByRole("button", { name: level === "none" ? en["lecture.start"] : en["lecture.pace.anyway"] })
    .click();
}

test("a lecture teaches, checks, unlocks with evidence; progress, /deepen and the daily pace", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const topic = `Terraform ${Date.now() % 100_000}`;
  await researchModule(page, topic);

  // A research module unlocks concepts: nothing is covered yet, the first chapter is next.
  const lectures = page.getByTestId("module-lectures");
  await expect(lectures).toBeVisible();
  const covered = page.getByTestId("progress-covered").getByTestId("progress-value");
  await expect(covered).toHaveText("0%");
  await expect(page.getByTestId("rotation-switch").first()).not.toBeChecked();
  const first = page.getByTestId("lecture-chapter").first();
  const chapter = (await first.locator("span.font-semibold").textContent()) ?? "";
  await page.getByRole("button", { name: fill(en["module.lectures.start"], { chapter }) }).click();
  await expect(page).toHaveURL(/\/sessions\//);
  const sessionId = page.url().split("/sessions/")[1] ?? "";

  // The plan next to the chat; the tutor teaches the first concept and asks a check question.
  const plan = page.getByTestId("lecture-plan");
  await expect(plan.getByTestId("lecture-concept").first()).toHaveAttribute("data-state", "not_covered");
  await begin(page, sessionId);
  await expect(page.getByText(/Quick check on /).first()).toBeVisible();
  await expect(page.getByTestId("unlock-proposal")).toHaveCount(0);

  // The answer is the evidence; the proposal shows it and the improved definition card.
  const message = page.getByLabel(en["session.message"], { exact: true });
  await message.click();
  await page.keyboard.type("It describes the cluster as code that a tool applies for you");
  await page.keyboard.press("Enter");
  const proposal = page.getByTestId("unlock-proposal");
  await expect(proposal).toBeVisible();
  await expect(proposal.getByTestId("unlock-evidence")).toContainText("the cluster as code");
  await expect(proposal.getByTestId("definition-diff").locator("ins")).toBeVisible();
  await proposal.getByRole("button", { name: en["lecture.unlock.accept"] }).click();
  await expect(proposal).toHaveAttribute("data-status", "accepted");
  // The tutor opened the source; the plan is one tab away.
  await page.getByRole("tab", { name: en["lecture.tab.plan"] }).click();
  await expect(plan.getByTestId("lecture-concept").first()).toHaveAttribute("data-state", "in_rotation");
  await expect(page.getByTestId("lecture-counts")).toContainText("1 of ");

  // /deepen opens a side panel that goes deeper and unlocks nothing.
  await message.click();
  await page.keyboard.type("/deepen how does it work underneath?");
  await page.keyboard.press("Enter");
  const deepen = page.getByTestId("aside-panel");
  await expect(deepen).toHaveAttribute("data-mode", "deepen");
  await expect(deepen).toContainText("Analogy");
  await deepen.getByRole("button", { name: en["session.deepen.close"] }).click();
  await expect(page.getByTestId("unlock-proposal")).toHaveCount(1);

  // Pause: the module page counts the unlocked concept in the first bar.
  await page.getByRole("link", { name: en["lecture.pause"] }).click();
  await expect(page).toHaveURL(/\/modules\//);
  await expect(covered).not.toHaveText("0%");
  await expect(page.getByTestId("rotation-switch").first()).toBeChecked();
  const moduleId = page.url().split("/modules/")[1] ?? "";

  // Lectures held today: three more, so the next one gets the serious notice with the forecast.
  const chapterId = (await (await page.request.get(`/api/modules/${moduleId}`)).json()).chapters[1].id;
  for (let i = (await pace(page, sessionId)).lecturesToday + 1; i < 3; i++) {
    const res = await page.request.post("/api/sessions", {
      data: { moduleId, outlineNodeId: chapterId, kind: "lecture" },
    });
    const held = (await res.json()) as SessionDetail;
    await page.request.post(`/api/sessions/${held.id}/messages`, { data: { text: "Let's start." } });
  }
  await page
    .getByTestId("lecture-chapter")
    .nth(1)
    .getByRole("button", { name: /^Start a lecture on / })
    .click();
  await expect(page).toHaveURL(/\/sessions\//);
  const notice = page.getByTestId("pace-notice");
  await expect(notice).toHaveAttribute("data-level", "serious");
  await expect(notice.getByRole("link", { name: en["lecture.pace.review"] })).toBeVisible();
  const forecast = page.getByTestId("forecast");
  await expect(forecast).toBeVisible();
  const hit = forecast.getByTestId("forecast-hit");
  const box = await hit.boundingBox();
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("forecast-tip")).toContainText(en["lecture.forecast.fromLecture"]);
  await forecast.getByRole("button", { name: en["lecture.forecast.showTable"] }).click();
  await expect(page.getByTestId("forecast-table").locator("tbody tr")).toHaveCount(14);

  // By hand: the concept goes out of the rotation again (its cards wait).
  await page.goto(`/modules/${moduleId}`);
  await page.getByTestId("rotation-switch").first().click();
  await expect(page.getByTestId("rotation-switch").first()).not.toBeChecked();
  await expect(covered).toHaveText("0%");
  expect(errors).toEqual([]);
});
