import type { FrameLocator, Page } from "@playwright/test";
import {
  ACCOUNT,
  CLIPPED_NAME,
  DEMO,
  demoBar,
  expectFullAppInNewTabs,
  expectMessage,
  expectNoSavedNames,
  forbiddenRequests,
  HEBREW_DEMO,
  LONG_NAME,
  message,
  openFramed,
  recordRegistrations,
  savedData,
  savedRoster,
  signInElsewhere,
  storedData,
} from "../demo";
import { expect, test } from "../fixtures";

const TEAM = ["Ava", "Ben", "Chloe", "Ethan", "James", "Liam", "Lucas", "Mia", "Noah", "Olivia"];
const HEBREW_TEAM = ["אווה", "אוליביה", "איתן", "בן", "ג׳יימס", "לוקאס", "ליאם", "מיה", "נוח", "קלואי"];

type App = Page | FrameLocator;
const people = (app: App) => app.getByTestId("staff-member");
const posts = (app: App) => app.locator('[data-card-id^="post-"]');
const filled = (app: App) => app.getByTestId("who-chip");
const scheduleButton = (app: App) => app.getByTestId("find-schedule-button");
const rosterTabs = (app: App) => app.getByRole("tablist", { name: "Rosters" }).getByRole("tab");
const rosterTab = (app: App) => app.getByRole("tab", { name: "Corner Bistro" });

async function expectSeed(app: App) {
  await expect(rosterTab(app)).toBeVisible();
  await expect(people(app)).toHaveCount(TEAM.length);
  await expect(people(app)).toContainText(TEAM);
  await expect(posts(app)).toContainText(["Kitchen", "Floor", "Host"]);
  await expect(posts(app)).toHaveCount(3);
  await expect(filled(app)).toHaveCount(0);
}

async function addPerson(app: App) {
  const before = await people(app).count();
  await app.getByTestId("staff-add").click();
  await expect(people(app)).toHaveCount(before + 1);
}

/** Renames a person, adds a post and finds a schedule. */
async function edit(page: Page) {
  await people(page).filter({ hasText: "Ava" }).getByRole("button", { name: "Edit name" }).click();
  await people(page).getByRole("textbox").fill("Stella");
  await people(page).getByRole("textbox").press("Enter");
  await expect(people(page).filter({ hasText: "Stella" })).toBeVisible();

  await page.getByTestId("add-position-button").click();
  await page.locator("input[data-pos-id]").fill("Bar");
  await page.locator("input[data-pos-id]").press("Enter");
  await expect(posts(page)).toContainText(["Bar", "Kitchen", "Floor", "Host"]);

  await scheduleButton(page).click();
  await expect(scheduleButton(page)).toHaveText("Schedule is optimal", { timeout: 30_000 });
  await expect(filled(page)).toHaveCount(12); // the open day: four posts, three shifts
}

async function addPost(page: Page) {
  const before = await posts(page).count();
  await page.getByTestId("add-position-button").click();
  await expect(posts(page)).toHaveCount(before + 1);
}

/** Share, a sentence to the assistant, and a second roster: each opens the message and does nothing else. */
async function blockedFeatures(page: Page) {
  await page.getByRole("button", { name: "Share Schedule" }).click();
  await expectMessage(page, "Sharing is part of the full app");

  await page.getByTestId("chat-input").fill("Ava can't work on Friday");
  await page.getByTestId("chat-send").click();
  await expect(message(page)).toContainText("It runs on your device after a one-time 1.1 GB download");
  await expectMessage(page, "The assistant is part of the full app");
  await expect(page.getByTestId("chat-panel")).not.toContainText("Friday");

  await page.getByRole("button", { name: "Add roster" }).click();
  await expectMessage(page, "The demo holds one roster");
  await expect(rosterTabs(page)).toHaveCount(1);
}

test("the demo leaves the saved roster and every stored key as they were", async ({ page, openApp, waitForSaved }) => {
  await openApp({ seed: savedRoster() });
  await addPerson(page);
  await waitForSaved();
  const before = await savedData(page);

  await page.goto(DEMO);
  await expectSeed(page);
  await expectNoSavedNames(page);
  await edit(page);
  await waitForSaved();
  await expectNoSavedNames(page);
  await page.reload();
  await expectSeed(page);
  await expectNoSavedNames(page);
  expect(await storedData(page)).toEqual(before);

  await page.goto("/");
  await expect(people(page)).toContainText(["Harper", "Member 5", "Oscar", "Ruby", "Zoe"]);
  await expect(posts(page)).toContainText(["Terrace", "Garden"]);
  await expect(rosterTab(page)).toHaveCount(0);
});

test("a real tab signing in and saving next to the demo changes nothing in it", async ({ page, context, openApp }) => {
  const forbidden = forbiddenRequests(page);
  await openApp({ seed: savedRoster(), path: DEMO });
  await expectSeed(page);

  const [real, witness] = [await context.newPage(), await context.newPage()];
  for (const tab of [real, witness]) {
    await tab.goto("/");
    await expect(people(tab)).toHaveCount(4);
  }
  await addPerson(real);
  await signInElsewhere(context, real, witness);

  await addPerson(page); // the demo goes on after the event
  await expect(people(page)).toContainText([...TEAM.slice(0, 7), "Member 11", ...TEAM.slice(7)]);
  await expectNoSavedNames(page);
  await expect(page.getByRole("img", { name: ACCOUNT.name })).toHaveCount(0);
  expect(forbidden).toEqual([]);
});

test("the app in a frame is the demo without being asked, and its dialogs add no history", async ({ page, openApp, waitForSaved }) => {
  await openApp({ seed: savedRoster() });
  await addPerson(page);
  await waitForSaved();
  const before = await savedData(page);

  const app = await openFramed(page, "/app/");
  await expectSeed(app);
  await addPerson(app);
  const entries = await page.evaluate(() => history.length);
  await people(app).filter({ hasText: "Ben" }).click({ button: "right" });
  await app.getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: "Delete" }).click();
  const dialog = app.getByRole("dialog", { name: "Delete Ben?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => history.length)).toBe(entries);

  expect(await storedData(page)).toEqual(before);
});

test("a visit to the demo contacts nobody and leaves nothing behind", async ({ page, context, openApp }) => {
  const forbidden = forbiddenRequests(page);
  const registrations = await recordRegistrations(page);
  await openApp({ path: DEMO });
  await expectSeed(page);
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect(page.getByTestId("chat-model-status")).toHaveCount(0);
  await edit(page);
  await blockedFeatures(page);
  expect(forbidden).toEqual([]);
  expect(registrations).toEqual([]);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await context.cookies()).toEqual([]);
  expect((await storedData(page)).databases).toEqual({});
});

test("Hebrew in the address: the Hebrew seed, right to left, over a stored English", async ({ page, openApp }) => {
  await openApp({ path: HEBREW_DEMO, language: "en" });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(rosterTab(page)).toBeVisible();
  await expect(people(page)).toContainText(HEBREW_TEAM);
  await expect(posts(page)).toContainText(["מטבח", "שירות", "אירוח"]);
  await expect(page.getByTestId("qualifications-pane")).toContainText("ברמן");
  await expect(scheduleButton(page)).toContainText("מצא סידור");
});

test("English in the address: the English seed, left to right, over a stored Hebrew", async ({ page, openApp }) => {
  await openApp({ path: DEMO, language: "he" });
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expectSeed(page);
  await expect(page.getByTestId("qualifications-pane")).toContainText("Bartender");
});

test("the demo is marked: the sticker, the bar and the tab's title", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await expect(page).toHaveTitle("Tumbleweed Demo");
  await expect(page.getByTestId("demo-chip")).toHaveText("Demo");
  await expect(demoBar(page)).toContainText("Demo");
  await expect(demoBar(page)).toBeInViewport({ ratio: 1 });
  await expect(demoBar(page).getByRole("button", { name: "Start over" })).toBeInViewport({ ratio: 1 });
  const fullApp = demoBar(page).getByRole("link", { name: "Open the full app" });
  await expect(fullApp).toBeInViewport({ ratio: 1 });
  await expect(demoBar(page).getByRole("link", { name: "Back to the site" })).toHaveAttribute("href", "/#en");
  await fullApp.click();
  await expect(page).toHaveURL(/\/app\/\?lang=en$/);
  await expect(page).toHaveTitle("Tumbleweed");
  await expect(demoBar(page)).toHaveCount(0);
});

test("the demo is marked in Hebrew, and its links keep the language", async ({ page, openApp }) => {
  await openApp({ path: HEBREW_DEMO });
  await expect(page.getByTestId("demo-chip")).toHaveText("דמו");
  await expect(demoBar(page).getByRole("button", { name: "התחלה מחדש" })).toBeInViewport({ ratio: 1 });
  await expect(demoBar(page).getByRole("link", { name: "חזרה לאתר" })).toHaveAttribute("href", "/#he");
  await expect(demoBar(page).getByRole("link", { name: "לאפליקציה המלאה" })).toHaveAttribute("href", "/app/?lang=he");
  await page.getByRole("button", { name: "שיתוף לוח משמרות" }).click();
  await expect(message(page).getByRole("heading")).toHaveText("השיתוף הוא חלק מהאפליקציה המלאה");
  await expect(message(page).getByRole("link", { name: "לאפליקציה המלאה" })).toHaveAttribute("href", "/app/?lang=he");
});

test("what the demo does not have is not on screen, and it is light over a stored dark theme", async ({ page, openApp }) => {
  await openApp({ path: DEMO, storage: { "tumbleweed-theme": "dark" } });
  await expect(demoBar(page)).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.getByRole("button", { name: "User menu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sync status" })).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
});

test("in a frame: no way back to the site, and the full app opens in a new tab", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  const app = await openFramed(page, DEMO);
  await expect(demoBar(app)).toBeVisible();
  await expect(demoBar(app).getByRole("link", { name: "Back to the site" })).toHaveCount(0);
  await expectFullAppInNewTabs(page, app, () => app.getByRole("button", { name: "Share Schedule" }).click());
});

test("Start over brings the seed back", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await addPerson(page);
  await demoBar(page).getByRole("button", { name: "Start over" }).click();
  await expectSeed(page);
});

test("sharing, the assistant and a second roster open the message, before there is a schedule too", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await blockedFeatures(page);
});

test("14 people, 6 posts, 5 qualifications and no more", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await expectSeed(page);
  for (let n = TEAM.length; n < 14; n++) await addPerson(page);
  await page.getByTestId("staff-add").click();
  await expectMessage(page, "The demo holds up to 14 people");
  await expect(people(page)).toHaveCount(14);

  for (let n = 3; n < 6; n++) await addPost(page);
  await page.getByTestId("add-position-button").click();
  await expectMessage(page, "The demo holds up to 6 posts");
  await expect(posts(page)).toHaveCount(6);

  const pane = page.getByTestId("qualifications-pane");
  const rows = pane.getByTestId(/^qualification-row-/);
  const newName = pane.getByRole("textbox", { name: "New qualification" });
  for (const [i, name] of ["Barista", "Cashier", "Driver"].entries()) {
    await newName.fill(name);
    await newName.press("Enter");
    await expect(rows).toHaveCount(3 + i);
  }
  await newName.fill("Sommelier");
  await newName.press("Enter");
  await expectMessage(page, "The demo holds up to 5 qualifications");
  await expect(rows).toHaveCount(5);

  // the message covers a person's popover too
  await people(page).filter({ hasText: "Ben" }).click();
  await page.getByTestId("person-qualification-add").click();
  const picker = page.getByTestId("person-qualifications-popover");
  await picker.getByRole("searchbox").fill("Sommelier");
  await picker.getByTestId("qualification-create").click();
  await expectMessage(page, "The demo holds up to 5 qualifications");
  await expect(rows).toHaveCount(5);
});

test("names of people, posts and the roster are clipped to 30 characters", async ({ page, openApp }) => {
  const TOO_LONG = "Names in the demo are up to 30 characters";
  await openApp({ path: DEMO });
  await people(page).filter({ hasText: "Ava" }).getByRole("button", { name: "Edit name" }).click();
  await people(page).getByRole("textbox").fill(LONG_NAME);
  await people(page).getByRole("textbox").press("Enter");
  await expectMessage(page, TOO_LONG);
  await expect(people(page).getByText(CLIPPED_NAME, { exact: true })).toBeVisible();

  await page.getByTestId("add-position-button").click();
  await page.locator("input[data-pos-id]").fill(LONG_NAME);
  await page.locator("input[data-pos-id]").press("Enter");
  await expectMessage(page, TOO_LONG);
  await expect(posts(page).first().getByText(CLIPPED_NAME, { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Roster actions" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await rosterTabs(page).getByRole("textbox").fill(LONG_NAME);
  await rosterTabs(page).getByRole("textbox").press("Enter");
  await expectMessage(page, TOO_LONG);
  await expect(rosterTabs(page)).toHaveText(CLIPPED_NAME);
});
