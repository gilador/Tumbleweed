import type { Page } from "@playwright/test";
import { AGREED, awake, dieWithoutNotice, fakeModel, held, heldDownload, modelRuns, reportMemory, sendCommand, turnOnDataSaver } from "../assistant";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, LONG_TEAM, solvableRoster } from "../seeds";

const drawer = (page: Page) => page.getByTestId("assistant-drawer");
const input = (page: Page) => page.getByTestId("chat-input");
const sendButton = (page: Page) => page.getByTestId("chat-send");
const modelStatus = (page: Page) => page.getByTestId("chat-model-status");
const stateLine = (page: Page) => page.getByTestId("chat-model-state");
const card = (page: Page) => page.getByTestId("chat-card");
const options = (page: Page) => page.getByTestId("chat-question-options").getByRole("button");
const kitchenMorning = (page: Page) => page.getByRole("button", { name: /^08:00\D+12:00/ }).first();
const barNoon = (page: Page) => page.getByRole("button", { name: /^12:00\D+16:00/ }).last();
const openStaffTab = (page: Page) => page.getByRole("navigation").getByRole("button", { name: "Staff" }).tap();

async function openAssistant(page: Page) {
  await page.getByTestId("tab-assistant").tap();
  await expect(input(page)).toBeVisible();
}

async function closeAssistant(page: Page) {
  await page.getByTestId("assistant-drawer-close").tap();
  await expect(drawer(page)).toBeHidden();
}

test.describe("the model's state", () => {
  test("a first visit downloads nothing until the person agrees, and is not asked again", async ({ page, openApp, reloadApp }) => {
    const downloads: string[] = [];
    page.on("request", (r) => r.url().includes("huggingface.co") && downloads.push(r.url()));
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect(modelStatus(page)).toContainText("Download the AI assistant");
    await expect(modelStatus(page)).toContainText("one-time 1.1 GB download");
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    expect(downloads).toEqual([]);
    await page.getByTestId("chat-model-consent").tap();
    await expect.poll(() => downloads.length).toBeGreaterThan(0);
    const before = downloads.length;
    await reloadApp();
    await openAssistant(page);
    await expect.poll(() => downloads.length).toBeGreaterThan(before);
    await expect(page.getByTestId("chat-model-consent")).toHaveCount(0);
  });

  for (const language of ["en", "he"] as const) {
    test(`the question fits the phone and says why replies will be slow (${language})`, async ({ page, openApp }) => {
      await fakeModel(page, { agreed: false });
      await openApp({ seed: solvableRoster(), language });
      await openAssistant(page);
      await expect(modelStatus(page)).toContainText(
        language === "he" ? "בטלפון העוזר פועל בלי המעבד הגרפי (GPU)" : "On phones the assistant runs without the graphics chip (GPU)"
      );
      await expect(modelStatus(page)).toBeInViewport({ ratio: 1 });
      await expect(input(page)).toBeInViewport({ ratio: 1 });
      await page.getByTestId("chat-model-consent").tap();
      await sendCommand(page, "put emma on kitchen in the morning");
      await expect(card(page)).toBeVisible();
    });
  }

  for (const language of ["en", "he"] as const) {
    test(`a phone with little memory is not offered the assistant, also with the model on it, and builds the roster (${language})`, async ({ page, openApp, reloadApp }) => {
      let downloads = 0;
      await reportMemory(page, 4);
      await fakeModel(page, { olderFile: true, download: async () => void downloads++ });
      await openApp({ seed: solvableRoster(), language });
      for (const _time of ["first", "again"]) {
        await openAssistant(page);
        await expect(modelStatus(page)).toContainText(language === "he" ? "העוזר לא זמין במכשיר הזה" : "The assistant isn't available on this device");
        for (const shown of [modelStatus(page), input(page)]) await expect(shown).toBeInViewport({ ratio: 1 });
        await input(page).fill("put emma on kitchen in the morning");
        await expect(sendButton(page)).toBeDisabled();
        await expect(modelStatus(page).getByRole("button")).toHaveCount(0);
        expect((await modelRuns(page)).starts).toBe(0);
        await reloadApp();
      }
      expect(downloads).toBe(0);
      await page.getByTestId("find-schedule-button").tap();
      await expect(kitchenMorning(page)).toContainText(new RegExp(`Emma|Liam|Olivia|${HEBREW_NAME}`), { timeout: 20_000 });
    });

    test(`after a crash while the model loads the assistant stays off and says why, until Retry (${language})`, async ({ page, openApp, reloadApp }) => {
      test.slow();
      let crashes = true;
      await fakeModel(page, { start: () => (crashes ? held().step() : Promise.resolve()) });
      await openApp({ seed: solvableRoster(), language });
      await openAssistant(page);
      await expect.poll(async () => (await modelRuns(page)).starts).toBe(1);
      await dieWithoutNotice(page);
      crashes = false;
      for (const _time of ["the page starts over", "the app is opened again later"]) {
        await reloadApp();
        await openAssistant(page);
        await expect(modelStatus(page)).toContainText(language === "he" ? "העוזר כבוי" : "The assistant is off");
        await input(page).fill("put emma on kitchen in the morning");
        await expect(sendButton(page)).toBeDisabled();
        expect((await modelRuns(page)).starts).toBe(0);
      }
      for (const shown of [modelStatus(page), page.getByTestId("chat-model-retry"), input(page)]) await expect(shown).toBeInViewport({ ratio: 1 });
      await page.getByTestId("chat-model-retry").tap();
      await sendCommand(page, "put emma on kitchen in the morning");
      await expect(card(page)).toBeVisible();
      await reloadApp();
      await openAssistant(page);
      await awake(stateLine(page)).toBeVisible();
      await expect(modelStatus(page)).toHaveCount(0);
    });
  }

  test("a phone with enough memory is asked as before", async ({ page, openApp }) => {
    await reportMemory(page, 8);
    await fakeModel(page, { agreed: false });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect(page.getByTestId("chat-model-consent")).toBeVisible();
  });

  test("after No the question is gone, also after a reload, until the next message asks again", async ({ page, openApp, reloadApp }) => {
    let downloads = 0;
    await fakeModel(page, { agreed: false, download: async () => void downloads++ });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await page.getByTestId("chat-model-decline").tap();
    await expect(modelStatus(page)).toHaveCount(0);
    await expect(stateLine(page)).toHaveCount(0);
    await reloadApp();
    await openAssistant(page);
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeEnabled();
    await expect(modelStatus(page)).toHaveCount(0);
    await sendButton(page).tap();
    await expect(page.getByTestId("chat-model-consent")).toBeVisible();
    await expect(input(page)).toHaveValue("put emma on kitchen in the morning");
    expect(downloads).toBe(0);
    await page.getByTestId("chat-model-consent").tap();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
    await sendButton(page).tap();
    await expect(card(page)).toBeVisible();
    expect(downloads).toBe(1);
  });

  for (const { language, ready, note } of [
    { language: "en", ready: "Ready", note: "The model is loaded and ready" },
    { language: "he", ready: "מוכן", note: "המודל טעון ומוכן" },
  ] as const) {
    test(`the line above the message box says the model is ready, and a tap explains it (${language})`, async ({ page, openApp }) => {
      await fakeModel(page);
      await openApp({ seed: solvableRoster(), language });
      await openAssistant(page);
      await expect(stateLine(page)).toHaveText(ready, { timeout: 30_000 });
      const line = (await stateLine(page).boundingBox())!;
      const box = (await input(page).boundingBox())!;
      expect(line.y + line.height).toBeLessThanOrEqual(box.y);
      const explanation = page.getByTestId("chat-model-state-note");
      await expect(explanation).toHaveCount(0);
      await stateLine(page).tap();
      await expect(explanation).toContainText(note);
      const seen = await explanation.evaluate((el) => {
        const r = el.getBoundingClientRect();
        el.style.pointerEvents = "auto";
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      });
      expect(seen).toBe(true);
    });
  }

  test("a blocked download says so, and Retry tries again", async ({ page, openApp }) => {
    const attempts: string[] = [];
    page.on("request", (r) => r.url().includes("huggingface.co") && attempts.push(r.url()));
    await openApp({ seed: solvableRoster(), storage: AGREED });
    await openAssistant(page);
    await expect(modelStatus(page)).toContainText("The model could not be loaded");
    const before = attempts.length;
    expect(before).toBeGreaterThan(0);
    await page.getByTestId("chat-model-retry").tap();
    await expect.poll(() => attempts.length).toBeGreaterThan(before);
    await expect(modelStatus(page)).toContainText("The model could not be loaded");
  });

  test("while it loads: the progress shows, typing works and Send waits", async ({ page, openApp }) => {
    const { download, finish } = heldDownload();
    await fakeModel(page, { download });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect(modelStatus(page)).toContainText("Downloading the model… 25%");
    await expect(modelStatus(page)).toContainText("25 of 100 MB · one-time download, kept on this device");
    await expect(modelStatus(page).getByRole("progressbar")).toBeVisible();
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    finish();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(modelStatus(page)).toHaveCount(0);
  });

  test("Send waits from the first moment, before the model's address is known", async ({ page, openApp }) => {
    await fakeModel(page);
    const { download: held, finish } = heldDownload();
    await page.route("**/src/chat/model/config.ts*", async (route) => {
      await held();
      await route.continue();
    });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    finish();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
  });

  test("Retry after a failed download makes the assistant ready", async ({ page, openApp }) => {
    let failures = 1;
    await fakeModel(page, {
      download: async () => {
        if (failures-- > 0) throw new Error("connection lost");
      },
    });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect(modelStatus(page)).toContainText("The model could not be loaded: connection lost");
    await page.getByTestId("chat-model-retry").tap();
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toBeVisible();
  });

  test("data saver: an update waits until Download anyway", async ({ page, openApp }) => {
    await turnOnDataSaver(page);
    await fakeModel(page, { olderFile: true });
    await openApp({ seed: solvableRoster() });
    await openAssistant(page);
    await expect(modelStatus(page)).toContainText("Data saver is on");
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    await page.getByTestId("chat-model-download").tap();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
  });
});

test.describe("commands", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await fakeModel(page);
    await openApp({
      seed: solvableRoster({ staff: ["Emma", { name: "Liam", unavailable: { Bar: [1] } }, "Olivia", "Noah"] }),
    });
    await openAssistant(page);
  });

  test("an empty message cannot be sent", async ({ page }) => {
    await expect(input(page)).toHaveAttribute("placeholder", "Type a message…", { timeout: 30_000 });
    await expect(sendButton(page)).toBeDisabled();
    await input(page).fill("   ");
    await expect(sendButton(page)).toBeDisabled();
  });

  test("Yes writes the card to the roster, and it survives a reload", async ({ page, reloadApp }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toContainText("Put Emma on Kitchen: morning");
    await page.getByTestId("chat-yes").tap();
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await expect(page.getByTestId("chat-card-outcome")).toHaveText("Applied");
    await closeAssistant(page);
    await expect(kitchenMorning(page)).toContainText("Emma");
    await reloadApp();
    await expect(kitchenMorning(page)).toContainText("Emma");
  });

  test("No cancels the card and the roster stays as it was", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await page.getByTestId("chat-no").tap();
    await expect(card(page)).toHaveAttribute("data-state", "cancelled");
    await expect(page.getByTestId("chat-card-outcome")).toHaveText("Cancelled");
    await closeAssistant(page);
    await expect(kitchenMorning(page)).toContainText("Unassigned");
  });

  test("a waiting card is still there after the drawer was closed", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toHaveAttribute("data-state", "open");
    await closeAssistant(page);
    await expect(kitchenMorning(page)).toContainText("Unassigned");
    await openAssistant(page);
    await page.getByTestId("chat-yes").tap();
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await closeAssistant(page);
    await expect(kitchenMorning(page)).toContainText("Emma");
  });

  test("an unknown name: the assistant offers to add the person, then shows the card", async ({ page }) => {
    await sendCommand(page, "put dana on bar at noon");
    await expect(drawer(page)).toContainText("Dana isn't on the roster. Add them?");
    await options(page).filter({ hasText: "Add Dana" }).tap();
    await expect(card(page)).toContainText("Add person: Dana");
    await expect(card(page)).toContainText("Put Dana on Bar: noon");
    await page.getByTestId("chat-yes").tap();
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await closeAssistant(page);
    await expect(barNoon(page)).toContainText("Dana");
    await openStaffTab(page);
    await expect(page.locator("[data-staff-row-id]").filter({ hasText: "Dana" })).toBeVisible();
  });

  test("someone unavailable: the card says why and Yes is off", async ({ page }) => {
    await sendCommand(page, "put liam on bar at noon");
    await expect(page.getByTestId("chat-card-blocked")).toHaveText("Liam is marked unavailable there (noon).");
    await expect(page.getByTestId("chat-yes")).toBeDisabled();
  });

  test("a request that is not supported gets the reason and no card", async ({ page }) => {
    await sendCommand(page, "open a late shift from 23:00 to 03:00");
    await expect(drawer(page)).toContainText("Named shifts with their own hours aren't supported yet.");
    await expect(card(page)).toHaveCount(0);
  });

  test("a message that is no command is not understood", async ({ page }) => {
    await sendCommand(page, "what a lovely day");
    await expect(drawer(page)).toContainText("I didn't understand that.");
    await expect(card(page)).toHaveCount(0);
  });
});

test("a new name stays in the letters it was typed in", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: ["נועה", "Liam", "Olivia", "Noah"] }) });
  await openAssistant(page);
  await sendCommand(page, "add Dana");
  await expect(card(page)).toContainText("Add person: Dana");
  await page.getByTestId("chat-no").tap();
  await sendCommand(page, "להוסיף את אמה לצוות");
  await expect(card(page).last()).toContainText("Add person: אמה");
});

test("a person's qualification is not offered as a new name", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ qualifications: ["Bartender", "Chef"] }) });
  await openAssistant(page);
  await sendCommand(page, "Emma is a bartender");
  await expect(drawer(page)).toContainText("That isn't supported yet.");
  await expect(card(page)).toHaveCount(0);
});

test("a person the assistant adds from the roster is in view when the Staff tab opens", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: LONG_TEAM }) });
  await openAssistant(page);
  await sendCommand(page, "add zoe");
  await page.getByTestId("chat-yes").tap();
  await expect(card(page)).toHaveAttribute("data-state", "applied");
  await closeAssistant(page);
  await openStaffTab(page);
  await expect(page.locator("[data-staff-row-id]").filter({ hasText: "Zoe" })).toBeInViewport({ ratio: 1 });
});
