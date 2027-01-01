import { expect, type Page, test } from "@playwright/test";
import type { SessionDetail } from "@sokra/shared";
import en from "../src/i18n/locales/en.json" with { type: "json" };

/** The context meter, the session details and compacting, on the fake model (SOKRA_FAKE_AI=1). */

/** A session with `turns` questions and answers, made through the API. */
async function session(page: Page, turns: number) {
  const modules = (await (await page.request.get("/api/modules")).json()) as { id: string; name: string }[];
  const moduleId = modules.find((m) => m.name === "Analysis II")?.id;
  const res = await page.request.post("/api/sessions", { data: { moduleId } });
  const { id } = (await res.json()) as SessionDetail;
  for (let n = 1; n <= turns; n++)
    await page.request.post(`/api/sessions/${id}/messages`, { data: { text: `Question number ${n}` } });
  return id;
}

const percent = async (page: Page) =>
  Number.parseInt((await page.getByTestId("context-meter").textContent()) ?? "", 10);

test("the meter opens the details, and compacting leaves a summary in the chat", async ({ page }) => {
  const id = await session(page, 4);
  await page.goto(`/sessions/${id}`);
  const meter = page.getByTestId("context-meter");
  await expect(meter).toHaveText(/^\d+%$/);
  const before = await percent(page);
  await meter.click();
  const details = page.getByTestId("session-details");
  await expect(details).toContainText(en["session.context.part.talk"]);
  await expect(details.getByTestId("context-percent")).toHaveText(`${before}%`);
  await expect(details.getByText("sokra-fake")).toBeVisible();
  await expect(details.getByTestId("context-state")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await expect(meter).toBeFocused();

  // While the panel shows the squeeze, the chat behind it waits with the card.
  await meter.click();
  await page.getByTestId("compact-now").click();
  await expect(page.getByTestId("compact-now")).toHaveText(en["session.context.compacting"]);
  await expect(page.getByTestId("compact-now")).toHaveText(en["session.context.compacted"]);
  await expect(details.getByTestId("context-state")).toBeVisible();
  await expect(page.getByTestId("compaction-card")).toHaveCount(0);
  await expect(details).toHaveCount(0);
  const card = page.getByTestId("compaction-card");
  await expect(card).toContainText("What you asked first: Question number 1");
  await expect(card).toContainText("Question number 4");

  // Every message is still there, and the summary stays after a reload and with the next answer.
  await page.reload();
  await expect(page.getByTestId("message-user")).toHaveCount(4);
  await expect(card).toBeVisible();
  await page.getByLabel(en["session.message"], { exact: true }).click();
  await page.keyboard.type("Go on");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("message-tutor")).toHaveCount(5);
  await expect(card).toHaveCount(1);
});

test("/compact opens the details and says when there is nothing to compact", async ({ page }) => {
  const id = await session(page, 1);
  await page.goto(`/sessions/${id}`);
  await page.getByLabel(en["session.message"], { exact: true }).click();
  await page.keyboard.type("/compact ");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("session-details")).toContainText("Nothing to compact yet");
  await expect(page.getByTestId("compact-now")).toBeDisabled();
});

test("a full session is compacted on its own after the answer", async ({ page }) => {
  const id = await session(page, 3);
  // The fake model never fills the budget: pretend it is full until the session was compacted.
  await page.route(`**/api/sessions/${id}`, async (route) => {
    const response = await route.fetch();
    const detail = (await response.json()) as SessionDetail;
    if (!detail.context.compactedAt) {
      detail.context.percent = 104;
      detail.context.parts.material = 49_000;
    }
    await route.fulfill({ response, json: detail });
  });
  await page.goto(`/sessions/${id}`);
  await expect(page.getByTestId("message-tutor")).toHaveCount(3);
  await expect(page.getByTestId("compaction-card")).toHaveCount(0);
  await page.getByLabel(en["session.message"], { exact: true }).click();
  await page.keyboard.type("One more");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("compaction-card")).toBeVisible();
  await expect(page.getByTestId("session-details")).toHaveCount(0);
});

test("on a phone the details are a bottom sheet", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  const id = await session(page, 4);
  await page.goto(`/sessions/${id}`);
  await page.getByTestId("context-meter").tap();
  const sheet = page.getByRole("dialog", { name: en["session.context.title"] });
  await expect(sheet).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByTestId("compact-now").tap();
  await expect(page.getByTestId("compaction-card")).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await context.close();
});

test("without motion the summary is there as soon as the model is done", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const id = await session(page, 4);
  await page.goto(`/sessions/${id}`);
  await page.getByTestId("context-meter").click();
  await expect(page.getByTestId("context-percent")).toHaveText(`${await percent(page)}%`);
  await page.getByTestId("compact-now").click();
  await expect(page.getByTestId("compaction-card")).toBeVisible();
  await expect(page.getByTestId("session-details")).toHaveCount(0);
});
