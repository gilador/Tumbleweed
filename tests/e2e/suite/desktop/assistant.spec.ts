import type { Page } from "@playwright/test";
import { AGREED, dieWithoutNotice, fakeModel, held, heldDownload, modelRuns, sendCommand, turnOnDataSaver } from "../assistant";
import { expect, test } from "../fixtures";
import { LONG_TEAM, solvableRoster } from "../seeds";

const panel = (page: Page) => page.getByTestId("chat-panel");
const input = (page: Page) => page.getByTestId("chat-input");
const sendButton = (page: Page) => page.getByTestId("chat-send");
const modelStatus = (page: Page) => page.getByTestId("chat-model-status");
const stateLine = (page: Page) => page.getByTestId("chat-model-state");
const card = (page: Page) => page.getByTestId("chat-card");
const options = (page: Page) => page.getByTestId("chat-question-options").getByRole("button");
const people = (page: Page) => page.getByTestId("staff-member");
const cell = (page: Page, post: number, shift: number) => page.locator(`.who[data-pi="${post}"][data-si="${shift}"]`);

const KITCHEN = 0;
const BAR = 1;
const MORNING = 0;
const NOON = 1;
const EMPTY = "click to assign";

test.describe("the model's state", () => {
  test("a first visit downloads nothing until the person agrees, and is not asked again", async ({ page, openApp, reloadApp }) => {
    const downloads: string[] = [];
    page.on("request", (r) => r.url().includes("huggingface.co") && downloads.push(r.url()));
    await openApp({ seed: solvableRoster() });
    await expect(modelStatus(page)).toContainText("Download the AI assistant");
    await expect(modelStatus(page)).toContainText("one-time 1.1 GB download");
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    expect(downloads).toEqual([]);
    await page.getByTestId("chat-model-consent").click();
    await expect.poll(() => downloads.length).toBeGreaterThan(0);
    const before = downloads.length;
    await reloadApp();
    await expect.poll(() => downloads.length).toBeGreaterThan(before);
    await expect(page.getByTestId("chat-model-consent")).toHaveCount(0);
  });

  test("without agreeing, the roster is still built by hand", async ({ page, openApp }) => {
    let downloads = 0;
    await fakeModel(page, { agreed: false, download: async () => void downloads++ });
    await openApp({ seed: solvableRoster() });
    await expect(page.getByTestId("chat-model-consent")).toBeVisible();
    await cell(page, KITCHEN, MORNING).click();
    await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option", { name: "Olivia" }).click();
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Olivia");
    await page.locator("#optimize-button:visible").click();
    for (const post of [KITCHEN, BAR]) for (const shift of [MORNING, NOON]) await expect(cell(page, post, shift)).not.toContainText(EMPTY, { timeout: 20_000 });
    expect(downloads).toBe(0);
  });

  test("agreeing makes the assistant ready", async ({ page, openApp }) => {
    await fakeModel(page, { agreed: false });
    await openApp({ seed: solvableRoster() });
    await page.getByTestId("chat-model-consent").click();
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toBeVisible();
    await expect(modelStatus(page)).toHaveCount(0);
  });

  for (const { gpu, slow } of [{ gpu: false, slow: 1 }, { gpu: true, slow: 0 }]) {
    test(`${gpu ? "with" : "without"} WebGPU the question ${slow ? "says why" : "does not say that"} replies will be slow`, async ({ page, openApp }) => {
      await fakeModel(page, { agreed: false });
      await page.addInitScript(
        (gpu) => Object.defineProperty(navigator, "gpu", { configurable: true, value: gpu ? { requestAdapter: async () => ({ info: {} }) } : undefined }),
        gpu
      );
      await openApp({ seed: solvableRoster() });
      await expect(page.getByTestId("chat-model-consent")).toBeVisible();
      await expect(modelStatus(page).getByText("so each reply can take 15 seconds or more")).toHaveCount(slow);
    });
  }

  test("in Hebrew the question is in Hebrew, right to left", async ({ page, openApp }) => {
    await fakeModel(page, { agreed: false });
    await openApp({ seed: solvableRoster(), language: "he" });
    await expect(modelStatus(page)).toContainText("להוריד את עוזר ה-AI");
    await expect(modelStatus(page)).toHaveCSS("direction", "rtl");
    await expect(page.getByTestId("chat-model-consent")).toHaveText("כן, להוריד");
  });

  test("after No the question is gone, also after a reload, until the next message asks again", async ({ page, openApp, reloadApp }) => {
    let downloads = 0;
    await fakeModel(page, { agreed: false, download: async () => void downloads++ });
    await openApp({ seed: solvableRoster() });
    await page.getByTestId("chat-model-decline").click();
    await expect(modelStatus(page)).toHaveCount(0);
    await expect(stateLine(page)).toHaveCount(0);
    await reloadApp();
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeEnabled();
    await expect(modelStatus(page)).toHaveCount(0);
    await sendButton(page).click();
    await expect(page.getByTestId("chat-model-consent")).toBeVisible();
    await expect(input(page)).toHaveValue("put emma on kitchen in the morning");
    expect(downloads).toBe(0);
    await page.getByTestId("chat-model-consent").click();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
    await sendButton(page).click();
    await expect(card(page)).toBeVisible();
    expect(downloads).toBe(1);
  });

  for (const { language, ready, note } of [
    { language: "en", ready: "Ready", note: "The model is loaded and ready" },
    { language: "he", ready: "מוכן", note: "המודל טעון ומוכן" },
  ] as const) {
    test(`the line above the message box says the model is ready, and a hover explains it (${language})`, async ({ page, openApp }) => {
      await fakeModel(page);
      await openApp({ seed: solvableRoster(), language });
      await input(page).click();
      await expect(stateLine(page)).toHaveText(ready, { timeout: 30_000 });
      const line = (await stateLine(page).boundingBox())!;
      const box = (await input(page).boundingBox())!;
      expect(line.y + line.height).toBeLessThanOrEqual(box.y);
      const explanation = page.getByTestId("chat-model-state-note");
      await expect(explanation).toHaveCount(0);
      await stateLine(page).hover();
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
    await expect(modelStatus(page)).toContainText("The model could not be loaded");
    const before = attempts.length;
    expect(before).toBeGreaterThan(0);
    await page.getByTestId("chat-model-retry").click();
    await expect.poll(() => attempts.length).toBeGreaterThan(before);
    await expect(modelStatus(page)).toContainText("The model could not be loaded");
  });

  test("without a model a command changes nothing and says the model is not ready", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster(), storage: AGREED });
    await expect(modelStatus(page)).toContainText("The model could not be loaded");
    await input(page).fill("put emma on kitchen in the morning");
    await sendButton(page).click();
    await expect(panel(page)).toContainText(/The model is still loading|The model could not be loaded\. Nothing was changed/);
    await expect(card(page)).toHaveCount(0);
  });

  test("while it loads: the progress shows, typing works and Send waits", async ({ page, openApp }) => {
    const { download, finish } = heldDownload();
    await fakeModel(page, { download });
    await openApp({ seed: solvableRoster() });
    await expect(stateLine(page)).toHaveText("Downloading model… 25%");
    await expect(input(page)).toHaveAttribute("placeholder", "The model is loading…");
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
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    finish();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
  });

  for (const crash of [true, false]) {
    test(`a page that ${crash ? "crashes while the model loads: the assistant stays off until Retry" : "is reloaded while the model loads: the assistant goes on"}`, async ({ page, openApp, reloadApp }) => {
      test.slow();
      let waits = true;
      await fakeModel(page, { start: () => (waits ? held().step() : Promise.resolve()) });
      await openApp({ seed: solvableRoster() });
      await input(page).fill("put");
      await expect.poll(async () => (await modelRuns(page)).starts).toBe(1);
      if (crash) await dieWithoutNotice(page);
      waits = false;
      await reloadApp();
      if (crash) {
        await expect(modelStatus(page)).toContainText("The assistant is off");
        await input(page).fill("put emma on kitchen in the morning");
        await expect(sendButton(page)).toBeDisabled();
        expect((await modelRuns(page)).starts).toBe(0);
        await page.getByTestId("chat-model-retry").click();
      }
      await sendCommand(page, "put emma on kitchen in the morning");
      await expect(card(page)).toBeVisible();
      await expect(modelStatus(page)).toHaveCount(0);
    });
  }

  test("a download the page crashes in counts as a load", async ({ page, openApp, reloadApp }) => {
    await fakeModel(page, heldDownload());
    await openApp({ seed: solvableRoster() });
    await expect(stateLine(page)).toHaveAttribute("data-phase", "downloading");
    await dieWithoutNotice(page);
    await reloadApp();
    await expect(modelStatus(page)).toContainText("The assistant is off");
  });

  test("Retry after a failed download makes the assistant ready", async ({ page, openApp }) => {
    let failures = 1;
    await fakeModel(page, {
      download: async () => {
        if (failures-- > 0) throw new Error("connection lost");
      },
    });
    await openApp({ seed: solvableRoster() });
    await expect(modelStatus(page)).toContainText("The model could not be loaded: connection lost");
    await page.getByTestId("chat-model-retry").click();
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toBeVisible();
  });

  test("data saver: an update waits until Download anyway", async ({ page, openApp }) => {
    await turnOnDataSaver(page);
    await fakeModel(page, { olderFile: true });
    await openApp({ seed: solvableRoster() });
    await expect(modelStatus(page)).toContainText("Data saver is on");
    await input(page).fill("put emma on kitchen in the morning");
    await expect(sendButton(page)).toBeDisabled();
    await page.getByTestId("chat-model-download").click();
    await expect(sendButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(modelStatus(page)).toHaveCount(0);
  });
});

test.describe("commands", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await fakeModel(page);
    await openApp({
      seed: solvableRoster({ staff: ["Emma", { name: "Liam", unavailable: { Bar: [NOON] } }, "Olivia", "Noah"] }),
    });
  });

  test("an empty message cannot be sent", async ({ page }) => {
    await expect(input(page)).toHaveAttribute("placeholder", "Type a message…", { timeout: 30_000 });
    await expect(sendButton(page)).toBeDisabled();
    await input(page).fill("   ");
    await expect(sendButton(page)).toBeDisabled();
    await input(page).press("Enter");
    await expect(input(page)).toHaveValue("   ");
  });

  test("Yes writes the card to the roster, and it survives a reload", async ({ page, reloadApp }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(input(page)).toHaveValue("");
    await expect(card(page)).toContainText("Put Emma on Kitchen: morning");
    await expect(cell(page, KITCHEN, MORNING)).toContainText(EMPTY);
    await page.getByTestId("chat-yes").click();
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await expect(page.getByTestId("chat-card-outcome")).toHaveText("Applied");
    await expect(page.getByTestId("chat-card-summary")).toHaveText("Put Emma on Kitchen: morning");
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma");
    await reloadApp();
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma");
    await expect(card(page)).toHaveCount(0);
  });

  test("No cancels the card and the roster stays as it was", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await page.getByTestId("chat-no").click();
    await expect(card(page)).toHaveAttribute("data-state", "cancelled");
    await expect(page.getByTestId("chat-card-outcome")).toHaveText("Cancelled");
    await expect(cell(page, KITCHEN, MORNING)).toContainText(EMPTY);
  });

  test("a typed yes answers the card", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toHaveAttribute("data-state", "open");
    await input(page).fill("yes");
    await input(page).press("Enter");
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma");
  });

  test("a new command replaces a card that was not answered", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toHaveAttribute("data-state", "open");
    await sendCommand(page, "remove liam, forget the rest");
    await expect(card(page).first()).toHaveAttribute("data-state", "inactive");
    await expect(card(page).last()).toContainText("Remove person: Liam");
    await page.getByTestId("chat-yes").click();
    await expect(people(page)).toContainText(["Emma", "Noah", "Olivia"]);
    await expect(cell(page, KITCHEN, MORNING)).toContainText(EMPTY);
  });

  test("a card is planned again when the roster changed under it", async ({ page }) => {
    await sendCommand(page, "put emma on kitchen in the morning");
    await expect(card(page)).toBeVisible();
    await cell(page, KITCHEN, MORNING).click();
    await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option", { name: "Olivia" }).click();
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Olivia");
    await page.getByTestId("chat-yes").click();
    await expect(panel(page)).toContainText("The roster changed. Here is the updated card.");
    await expect(card(page).last()).toContainText("Emma replaces Olivia on Kitchen: morning");
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Olivia");
    await page.getByTestId("chat-yes").click();
    await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma");
  });

  test("an unknown name: the assistant offers to add the person, then shows the card", async ({ page }) => {
    await sendCommand(page, "put dana on bar at noon");
    await expect(panel(page)).toContainText("Dana isn't on the roster. Add them?");
    await options(page).filter({ hasText: "Add Dana" }).click();
    await expect(options(page).filter({ hasText: "Add Dana" })).toHaveAttribute("aria-pressed", "true");
    await expect(card(page)).toContainText("Add person: Dana");
    await expect(card(page)).toContainText("Put Dana on Bar: noon");
    await expect(people(page)).toHaveCount(4);
    await page.getByTestId("chat-yes").click();
    await expect(people(page).filter({ hasText: "Dana" })).toBeVisible();
    await expect(cell(page, BAR, NOON)).toContainText("Dana");
  });

  test("someone unavailable: the card says why and Yes is off", async ({ page }) => {
    await sendCommand(page, "put liam on bar at noon");
    await expect(page.getByTestId("chat-card-blocked")).toHaveText("Liam is marked unavailable there (noon).");
    await expect(page.getByTestId("chat-yes")).toBeDisabled();
    await page.getByTestId("chat-no").click();
    await expect(card(page)).toHaveAttribute("data-state", "cancelled");
    await expect(cell(page, BAR, NOON)).toContainText(EMPTY);
  });

  test("availability: the marks change on the person", async ({ page }) => {
    await sendCommand(page, "emma can't work in the morning");
    await expect(card(page)).toContainText("Emma can't work: morning");
    await page.getByTestId("chat-yes").click();
    await expect(card(page)).toHaveAttribute("data-state", "applied");
    await people(page).filter({ hasText: "Emma" }).click();
    for (const post of ["Kitchen", "Bar"]) {
      await expect(page.getByTestId("availability-cell").and(page.getByLabel(new RegExp(`^${post}, 08:00`)))).toHaveAttribute("data-available", "none");
      await expect(page.getByTestId("availability-cell").and(page.getByLabel(new RegExp(`^${post}, 12:00`)))).toHaveAttribute("data-available", "all");
    }
  });

  test("fill the roster: Yes assigns every shift", async ({ page }) => {
    await sendCommand(page, "fill the roster");
    await expect(card(page)).toContainText("Fill in the roster automatically");
    await page.getByTestId("chat-yes").click();
    await expect(card(page)).toHaveAttribute("data-state", "applied", { timeout: 20_000 });
    for (const post of [KITCHEN, BAR]) for (const shift of [MORNING, NOON]) await expect(cell(page, post, shift)).not.toContainText(EMPTY);
  });

  test("a question is answered without a card", async ({ page }) => {
    await sendCommand(page, "who is on kitchen");
    await expect(panel(page)).toContainText("Nobody is on a shift there.");
    await expect(card(page)).toHaveCount(0);
  });

  test("a request that is not supported gets the reason and no card", async ({ page }) => {
    await sendCommand(page, "open a late shift from 23:00 to 03:00");
    await expect(panel(page)).toContainText("Named shifts with their own hours aren't supported yet.");
    await expect(card(page)).toHaveCount(0);
  });

  test("a message that is no command is not understood", async ({ page }) => {
    await sendCommand(page, "what a lovely day");
    await expect(panel(page)).toContainText("I didn't understand that.");
    await expect(card(page)).toHaveCount(0);
  });
});

test("someone without the post's qualification: the card names what is missing", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({
    seed: solvableRoster({
      staff: ["Emma", { name: "Liam", qualifications: ["Chef"] }, { name: "Olivia", qualifications: ["Chef"] }, "Noah"],
      posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
      qualifications: ["Chef"],
    }),
  });
  await sendCommand(page, "put emma on kitchen in the morning");
  await expect(page.getByTestId("chat-card-blocked")).toHaveText("Emma is not qualified there, missing: Chef.");
  await expect(page.getByTestId("chat-yes")).toBeDisabled();
});

test("a name two people share: picking one leads to their card", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: ["Emma Stone", "Emma Frost", "Olivia", "Noah"] }) });
  await sendCommand(page, "put emma on kitchen in the morning");
  await expect(panel(page)).toContainText("Which emma do you mean?");
  await expect(options(page)).toHaveText(["Emma Stone", "Emma Frost"]);
  await options(page).filter({ hasText: "Emma Frost" }).click();
  await expect(card(page)).toContainText("Put Emma Frost on Kitchen: morning");
  await page.getByTestId("chat-yes").click();
  await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma Frost");
});

test("in Hebrew the replies are in Hebrew, right to left", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster(), language: "he" });
  await sendCommand(page, "put emma on kitchen in the morning");
  await expect(card(page)).toContainText("שיבוץ: Emma ← Kitchen");
  await expect(card(page)).toHaveAttribute("dir", "rtl");
  await page.getByTestId("chat-yes").click();
  await expect(cell(page, KITCHEN, MORNING)).toContainText("Emma");
});

test("a new name stays in the letters it was typed in", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: ["נועה", "Liam", "Olivia", "Noah"] }) });
  await sendCommand(page, "add Dana");
  await expect(card(page)).toContainText("Add person: Dana");
  await page.getByTestId("chat-no").click();
  await sendCommand(page, "להוסיף את אמה לצוות");
  await expect(card(page).last()).toContainText("Add person: אמה");
});

test("a person's qualification is not offered as a new name", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ qualifications: ["Bartender", "Chef"] }) });
  await sendCommand(page, "Emma is a bartender");
  await expect(panel(page)).toContainText("That isn't supported yet.");
  await expect(card(page)).toHaveCount(0);
});

test("a person the assistant adds to a long team is in view in the staff list", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: LONG_TEAM }) });
  await sendCommand(page, "add zoe");
  await page.getByTestId("chat-yes").click();
  await expect(people(page)).toHaveCount(31);
  await expect(people(page).filter({ hasText: "Zoe" })).toBeInViewport({ ratio: 1 });
});
