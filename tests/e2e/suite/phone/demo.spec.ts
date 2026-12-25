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
const people = (app: App) => app.locator("[data-staff-row-id]");
const posts = (app: App) => app.getByTestId(/^post-requirements-/);
const scheduleButton = (app: App) => app.getByTestId("find-schedule-button");
const rosterButton = (app: App) => app.getByRole("button", { name: "Corner Bistro", exact: true }).first();
const openTab = (app: App, name: string) => app.getByRole("navigation").getByRole("button", { name }).click();

/** Ends on the Staff tab. */
async function expectSeed(app: App) {
  await openTab(app, "Posts");
  await expect(posts(app)).toContainText(["Kitchen", "Floor", "Host"]);
  await expect(posts(app)).toHaveCount(3);
  await openTab(app, "Staff");
  await expect(people(app)).toHaveCount(TEAM.length);
  await expect(people(app)).toContainText(TEAM);
}

/** On the Staff tab. */
async function addPerson(app: App) {
  const before = await people(app).count();
  await app.getByRole("button", { name: "Add staff member" }).click();
  await expect(people(app)).toHaveCount(before + 1);
}

/** Renames a person, adds a post and finds a schedule. */
async function edit(page: Page) {
  await openTab(page, "Staff");
  await people(page).filter({ hasText: "Ava" }).getByTestId("staff-row-more").click();
  await page.getByTestId("edit-staff-name-input").fill("Stella");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(people(page).filter({ hasText: "Stella" })).toBeVisible();

  await openTab(page, "Posts");
  await page.getByRole("button", { name: "Add Post" }).click();
  await expect(posts(page)).toHaveCount(4);

  await openTab(page, "Assignments");
  await scheduleButton(page).click();
  await expect(scheduleButton(page)).toHaveText("Schedule is optimal", { timeout: 30_000 });
}

/** On the Assignments tab. Share, a sentence to the assistant, and a second roster: each opens the message and does nothing else. */
async function blockedFeatures(page: Page) {
  await page.getByRole("button", { name: "Share Schedule" }).click();
  await expectMessage(page, "Sharing is part of the full app");

  await page.getByTestId("tab-assistant").click();
  await page.getByTestId("chat-input").fill("Ava can't work on Friday");
  await page.getByTestId("chat-send").click();
  await expect(message(page)).toContainText("It runs on your device after a one-time 1.1 GB download");
  await expectMessage(page, "The assistant is part of the full app");
  await expect(page.getByTestId("chat-panel")).not.toContainText("Friday");
  await page.getByTestId("assistant-drawer-close").click();

  await rosterButton(page).click();
  await page.getByRole("button", { name: "Add roster" }).click();
  await expectMessage(page, "The demo holds one roster");
  await rosterButton(page).click();
  await expect(page.getByRole("button", { name: /^Rename roster/ })).toHaveCount(1);
  await rosterButton(page).click();
}

test("the demo leaves the saved roster and every stored key as they were", async ({ page, openApp, waitForSaved }) => {
  await openApp({ seed: savedRoster() });
  await openTab(page, "Staff");
  await addPerson(page);
  await waitForSaved();
  const before = await savedData(page);

  await page.goto(DEMO);
  await expect(page.getByText("Corner Bistro").first()).toBeVisible();
  await expectNoSavedNames(page);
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
  await openTab(page, "Staff");
  await expect(people(page)).toHaveCount(5);
  await expect(people(page)).toContainText(["Harper", "Member 5", "Oscar", "Ruby", "Zoe"]);
  await openTab(page, "Posts");
  await expect(posts(page)).toContainText(["Terrace", "Garden"]);
});

test("a real tab signing in and saving next to the demo changes nothing in it", async ({ page, context, openApp }) => {
  const forbidden = forbiddenRequests(page);
  await openApp({ seed: savedRoster(), path: DEMO });
  await expectSeed(page);

  const [real, witness] = [await context.newPage(), await context.newPage()];
  for (const tab of [real, witness]) {
    await tab.goto("/");
    await openTab(tab, "Staff");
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

test("the app in a frame is the demo without being asked, and its sheets add no history", async ({ page, openApp, waitForSaved }) => {
  await openApp({ seed: savedRoster() });
  await openTab(page, "Staff");
  await addPerson(page);
  await waitForSaved();
  const before = await savedData(page);

  const app = await openFramed(page, "/app/");
  await expectSeed(app);
  await addPerson(app);
  const entries = await page.evaluate(() => history.length);
  await app.getByTestId("staff-clear").click();
  const dialog = app.getByRole("dialog", { name: "Remove all staff?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await app.getByTestId("tab-assistant").click();
  await expect(app.getByTestId("assistant-drawer")).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  await app.getByTestId("assistant-drawer-close").click();
  await expect(app.getByRole("navigation")).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entries);

  expect(await storedData(page)).toEqual(before);
});

test("a visit to the demo contacts nobody and leaves nothing behind, the assistant open too", async ({ page, context, openApp }) => {
  const forbidden = forbiddenRequests(page);
  const registrations = await recordRegistrations(page);
  await openApp({ path: DEMO });
  await page.getByTestId("tab-assistant").click();
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect(page.getByTestId("chat-model-status")).toHaveCount(0);
  await page.getByTestId("assistant-drawer-close").click();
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
  await expect(scheduleButton(page)).toContainText("מצא סידור");
  await openTab(page, "עמדות");
  await expect(posts(page)).toContainText(["מטבח", "שירות", "אירוח"]);
  await openTab(page, "צוות");
  await expect(people(page)).toContainText(HEBREW_TEAM);
});

test("English in the address: the English seed, left to right, over a stored Hebrew", async ({ page, openApp }) => {
  await openApp({ path: DEMO, language: "he" });
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expectSeed(page);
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
  await expect(page.getByRole("navigation").getByRole("button")).toHaveText([/Assignments/, /Posts/, /Staff/, /Qualifications/]);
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
  await openTab(page, "Staff");
  await addPerson(page);
  await demoBar(page).getByRole("button", { name: "Start over" }).click();
  await expectSeed(page);
});

test("sharing, the assistant and a second roster open the message", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await blockedFeatures(page);
});

test("the phone's back button closes the message, not the demo", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await page.getByRole("button", { name: "Share Schedule" }).click();
  await expect(message(page)).toBeVisible();
  await page.goBack();
  await expect(message(page)).toBeHidden();
  await expect(demoBar(page)).toBeVisible();
});

test("14 people, 6 posts, 5 qualifications and no more", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await expectSeed(page);
  for (let n = TEAM.length; n < 14; n++) await addPerson(page);
  await page.getByRole("button", { name: "Add staff member" }).click();
  await expectMessage(page, "The demo holds up to 14 people");
  await expect(people(page)).toHaveCount(14);

  await openTab(page, "Posts");
  for (let n = 4; n <= 6; n++) {
    await page.getByRole("button", { name: "Add Post" }).click();
    await expect(posts(page)).toHaveCount(n);
  }
  await page.getByRole("button", { name: "Add Post" }).click();
  await expectMessage(page, "The demo holds up to 6 posts");
  await expect(posts(page)).toHaveCount(6);

  await openTab(page, "Qualifications");
  const tab = page.getByTestId("qualifications-tab");
  const rows = tab.getByTestId(/^qualification-row-/);
  const newName = tab.getByRole("textbox", { name: "New qualification" });
  for (const [i, name] of ["Barista", "Cashier", "Driver"].entries()) {
    await newName.fill(name);
    await newName.press("Enter");
    await expect(rows).toHaveCount(3 + i);
  }
  await newName.fill("Sommelier");
  await newName.press("Enter");
  await expectMessage(page, "The demo holds up to 5 qualifications");
  await expect(rows).toHaveCount(5);
});

test("names of people, posts and the roster are clipped to 30 characters", async ({ page, openApp }) => {
  const TOO_LONG = "Names in the demo are up to 30 characters";
  await openApp({ path: DEMO });
  await openTab(page, "Staff");
  await people(page).filter({ hasText: "Ava" }).getByTestId("staff-row-more").click();
  await page.getByTestId("edit-staff-name-input").fill(LONG_NAME);
  await page.getByRole("button", { name: "Save" }).click();
  await expectMessage(page, TOO_LONG);
  await expect(people(page).getByText(CLIPPED_NAME, { exact: true })).toBeVisible();

  await openTab(page, "Posts");
  await page.getByRole("button", { name: "Rename position" }).first().click();
  await page.getByRole("textbox").fill(LONG_NAME);
  await page.getByRole("textbox").press("Enter");
  await expectMessage(page, TOO_LONG);
  await expect(posts(page).first().getByText(CLIPPED_NAME, { exact: true })).toBeVisible();

  await rosterButton(page).click();
  await page.getByRole("button", { name: /^Rename roster/ }).click();
  await page.getByRole("menu").getByRole("textbox").fill(LONG_NAME);
  await page.getByRole("menu").getByRole("textbox").press("Enter");
  await expectMessage(page, TOO_LONG);
  await expect(page.getByRole("button", { name: CLIPPED_NAME, exact: true }).first()).toBeVisible();
});
