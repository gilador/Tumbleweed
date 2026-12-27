import type { Page } from "@playwright/test";
import { awake, fakeModel, held, modelRuns, sendUnprepared, setHidden } from "../assistant";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const input = (page: Page) => page.getByTestId("chat-input");
const stateLine = (page: Page) => page.getByTestId("chat-model-state");
const card = (page: Page) => page.getByTestId("chat-card");

const ASLEEP = "Idle";
const READY = "Ready";
const PUT_EMMA = "put emma on kitchen in the morning";

test.slow();

async function openAssistant(page: Page) {
  await page.getByTestId("tab-assistant").tap();
  await expect(page.getByTestId("assistant-drawer")).toBeVisible();
}

test("the app loads nothing until the assistant is opened", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster() });
  // the closed drawer is there, with the file already found
  await expect(stateLine(page)).toHaveText(ASLEEP, { timeout: 30_000 });
  expect(await modelRuns(page)).toEqual({ starts: 0, live: 0 });
  await openAssistant(page);
  await awake(stateLine(page)).toHaveText(READY);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 1 });
});

test("in the background the memory is freed at once, and a return alone does not load it", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster() });
  await openAssistant(page);
  await sendUnprepared(page, PUT_EMMA);
  await awake(card(page)).toBeVisible();
  await setHidden(page, true);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });
  await setHidden(page, false);
  await expect(stateLine(page)).toHaveText(ASLEEP);
  await awake(card(page)).toBeVisible();
  expect((await modelRuns(page)).starts).toBe(1);
  await input(page).pressSequentially("p");
  await awake(stateLine(page)).toHaveText(READY);
});

test("in the background during a command: the same command is answered once after the return", async ({ page, openApp }) => {
  let readings = 0;
  const first = held();
  await fakeModel(page, { read: () => (readings++ === 0 ? first.step() : Promise.resolve()) });
  await openApp({ seed: solvableRoster() });
  await openAssistant(page);
  await sendUnprepared(page, PUT_EMMA);
  await awake.poll(() => readings).toBe(1);
  await setHidden(page, true);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });
  await expect(page.getByTestId("chat-reading")).toBeVisible();
  await setHidden(page, false);
  await awake(card(page)).toBeVisible();
  await expect(page.getByTestId("chat-reading")).toHaveCount(0);
  expect(readings).toBe(2);
  await expect(card(page)).toHaveCount(1);
  await expect(page.getByTestId("chat-panel").getByText(PUT_EMMA)).toHaveCount(1);
});

test("on Safari, which stops the model only after its current step: the new one waits, and the command is answered", async ({ page, openApp }) => {
  let readings = 0;
  const first = held();
  const step = held();
  await page.addInitScript(() => Object.defineProperty(navigator, "vendor", { configurable: true, value: "Apple Computer, Inc." }));
  await fakeModel(page, { read: () => (readings++ === 0 ? first.step() : Promise.resolve()), stopsLate: step.step });
  await openApp({ seed: solvableRoster() });
  await openAssistant(page);
  await sendUnprepared(page, PUT_EMMA);
  await awake.poll(() => readings).toBe(1);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page.getByTestId("chat-reading")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 1 });
  step.finish();
  await awake(card(page)).toBeVisible();
  expect(readings).toBe(2);
  expect(await modelRuns(page)).toEqual({ starts: 2, live: 1 });
  expect(await page.evaluate(() => window.suiteModel.most)).toBe(1);
  await expect(card(page)).toHaveCount(1);
});

for (const startOutlivesExit of [false, true]) {
  test(`in the background while the model loads: nothing stays loaded${startOutlivesExit ? ", also when the library cannot stop it yet" : ""}`, async ({ page, openApp }) => {
    const { step, finish } = held();
    await fakeModel(page, { start: step, startOutlivesExit });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect.poll(async () => (await modelRuns(page)).starts).toBe(1);
    await setHidden(page, true);
    await expect(stateLine(page)).toHaveText(ASLEEP);
    finish();
    await page.waitForTimeout(500);
    expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });
    await setHidden(page, false);
    await sendUnprepared(page, PUT_EMMA);
    await awake(card(page)).toBeVisible();
    expect(await modelRuns(page)).toEqual({ starts: 2, live: 1 });
  });
}

test("a quick return while a load cannot be stopped yet: never two models at once", async ({ page, openApp }) => {
  const { step, finish } = held();
  await fakeModel(page, { start: step, startOutlivesExit: true });
  await openApp({ seed: solvableRoster() });
  await openAssistant(page);
  await expect.poll(async () => (await modelRuns(page)).starts).toBe(1);
  await setHidden(page, true);
  await setHidden(page, false);
  await sendUnprepared(page, PUT_EMMA);
  await expect(stateLine(page)).toHaveText("Waking up…");
  await page.waitForTimeout(300);
  expect((await modelRuns(page)).starts).toBe(1);
  finish();
  await awake(card(page)).toBeVisible();
  expect(await modelRuns(page)).toEqual({ starts: 2, live: 1 });
  expect(await page.evaluate(() => window.suiteModel.most)).toBe(1);
});

test("an open drawer that nobody uses lets the model sleep, and does not wake it", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster() });
  await page.clock.install();
  await openAssistant(page);
  await awake(stateLine(page)).toHaveText(READY);
  await page.clock.runFor(125_000);
  await expect(stateLine(page)).toHaveText(ASLEEP);
  await page.clock.runFor(125_000);
  expect(await modelRuns(page)).toEqual({ starts: 1, live: 0 });
});

for (const { language, asleep, note } of [
  { language: "en", asleep: ASLEEP, note: "Your next message wakes it" },
  { language: "he", asleep: "במצב שינה", note: "ההודעה הבאה תעיר אותו" },
] as const) {
  test(`a tap on the line explains it and a tap elsewhere closes it, on a narrow phone (${language})`, async ({ page, openApp }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await fakeModel(page);
    await openApp({ seed: solvableRoster(), language });
    await openAssistant(page);
    await awake(stateLine(page)).toHaveAttribute("data-phase", "ready");
    await setHidden(page, true);
    await setHidden(page, false);
    await expect(stateLine(page)).toHaveText(asleep);
    await stateLine(page).tap();
    const explanation = page.getByTestId("chat-model-state-note");
    await expect(explanation).toContainText(note);
    for (const box of [(await explanation.boundingBox())!, (await stateLine(page).boundingBox())!]) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375);
    }
    await page.getByTestId("assistant-drawer-header").tap();
    await expect(explanation).toHaveCount(0);
  });
}
