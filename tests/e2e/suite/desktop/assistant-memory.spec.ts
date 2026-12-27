import type { Page } from "@playwright/test";
import { awake, fakeModel, held, modelRuns, sendUnprepared, setHidden } from "../assistant";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const input = (page: Page) => page.getByTestId("chat-input");
const stateLine = (page: Page) => page.getByTestId("chat-model-state");
const card = (page: Page) => page.getByTestId("chat-card");
const kitchenMorning = (page: Page) => page.locator('.who[data-pi="0"][data-si="0"]');

const ASLEEP = "Idle";
const READY = "Ready";
const PUT_EMMA = "put emma on kitchen in the morning";

test.slow();

/** The app with the file on the device; the clock is the test's from here on. */
async function open(page: Page, openApp: (o: { seed: ReturnType<typeof solvableRoster>; language?: "en" | "he" }) => Promise<void>, asleep = ASLEEP, language: "en" | "he" = "en") {
  await openApp({ seed: solvableRoster(), language });
  await expect(stateLine(page)).toHaveText(asleep, { timeout: 30_000 });
  await page.clock.install();
}

test("opening the app loads nothing; the first letter does, and is kept", async ({ page, openApp }) => {
  await fakeModel(page);
  await open(page, openApp);
  expect(await modelRuns(page)).toEqual({ starts: 0, live: 0 });
  await input(page).pressSequentially("p");
  await awake(stateLine(page)).toHaveText(READY);
  await expect(input(page)).toHaveValue("p");
  await expect(page.getByTestId("chat-send")).toBeEnabled();
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 1 });
});

test("a command sent while the model wakes is answered", async ({ page, openApp }) => {
  const { step, finish } = held();
  await fakeModel(page, { start: step });
  await open(page, openApp);
  await sendUnprepared(page, PUT_EMMA);
  await expect(stateLine(page)).toHaveText("Waking up…");
  await expect(page.getByTestId("chat-reading")).toBeVisible();
  finish();
  await awake(card(page)).toBeVisible();
});

test("letters typed before the file was found still wake the model", async ({ page, openApp }) => {
  const { step, finish } = held();
  await fakeModel(page, { olderFile: true, download: step });
  await openApp({ seed: solvableRoster() });
  await expect(stateLine(page)).toContainText("25%", { timeout: 30_000 });
  await input(page).pressSequentially("p");
  finish();
  await awake(stateLine(page)).toHaveText(READY);
  await expect(input(page)).toHaveValue("p");
});

test("2 minutes unused: the memory is freed, and the chat and its card stay", async ({ page, openApp }) => {
  let downloads = 0;
  await fakeModel(page, { download: async () => void downloads++ });
  await open(page, openApp);
  await sendUnprepared(page, PUT_EMMA);
  await awake(card(page)).toBeVisible();
  await page.clock.runFor(115_000);
  await awake(stateLine(page)).toHaveText(READY);
  await page.clock.runFor(10_000);
  await expect(stateLine(page)).toHaveText(ASLEEP);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });
  await expect(page.getByTestId("chat-panel")).toContainText(PUT_EMMA);

  await card(page).getByRole("button", { name: "Yes" }).click();
  await expect(kitchenMorning(page)).toContainText(/emma/i);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });

  await sendUnprepared(page, "put liam on bar at noon");
  await awake(card(page)).toHaveCount(2);
  expect(await modelRuns(page)).toEqual({ starts: 2, live: 1 });
  expect(downloads).toBe(1);
});

test("a hidden tab: the memory is freed after 30 seconds, not before", async ({ page, openApp }) => {
  await fakeModel(page);
  await open(page, openApp);
  await input(page).pressSequentially("p");
  await awake(stateLine(page)).toHaveText(READY);
  await setHidden(page, true);
  await page.clock.runFor(28_000);
  expect((await modelRuns(page)).live).toBe(1);
  await setHidden(page, false);
  await page.clock.runFor(10_000);
  expect((await modelRuns(page)).live).toBe(1);
  await setHidden(page, true);
  await page.clock.runFor(31_000);
  await expect.poll(async () => (await modelRuns(page)).live).toBe(0);
  await setHidden(page, false);
  await expect(stateLine(page)).toHaveText(ASLEEP);
  expect((await modelRuns(page)).starts).toBe(1);
});

test("a hidden tab finishes the command first", async ({ page, openApp }) => {
  const { step, finish } = held();
  await fakeModel(page, { read: step });
  await open(page, openApp);
  await sendUnprepared(page, PUT_EMMA);
  await awake(stateLine(page)).toHaveText(READY);
  await setHidden(page, true);
  await page.clock.runFor(60_000);
  expect((await modelRuns(page)).live).toBe(1);
  finish();
  await awake(card(page)).toBeVisible();
  await expect.poll(() => modelRuns(page)).toEqual({ starts: 1, live: 0 });
});

for (const { language, asleep, note } of [
  { language: "en", asleep: ASLEEP, note: "The model is unloaded while unused, to free about 2 GB of memory. Your next message wakes it" },
  { language: "he", asleep: "במצב שינה", note: "כשלא משתמשים במודל הוא יורד מהזיכרון ומפנה בערך 2 GB. ההודעה הבאה תעיר אותו" },
] as const) {
  test(`hovering the line explains why the model is idle (${language})`, async ({ page, openApp }) => {
    await fakeModel(page);
    await open(page, openApp, asleep, language);
    await stateLine(page).hover();
    await expect(page.getByTestId("chat-model-state-note")).toContainText(note);
    const box = (await page.getByTestId("chat-model-state-note").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
}
