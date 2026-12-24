import type { Page } from "@playwright/test";
import { LOCAL_STORAGE_KEY } from "../../../../src/lib/localStorageUtils";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const goTo = (page: Page, tab: string) => page.getByRole("navigation").getByRole("button", { name: tab }).click();
const people = (page: Page) => page.locator("[data-staff-row-id]");
const posts = (page: Page) => page.getByTestId(/^post-requirements-/);
const slots = (page: Page, post: string, state: string) =>
  page.getByRole("button", { name: new RegExp(`^${post}, .*: ${state}$`) });
const newerData = (page: Page) => page.getByRole("alertdialog");
const loadNotice = (page: Page) => page.getByRole("dialog", { name: "Your saved roster could not be opened" });

async function addPerson(page: Page) {
  const before = await people(page).count();
  await page.getByRole("button", { name: "Add staff member" }).click();
  await expect(people(page)).toHaveCount(before + 1);
}

test("first visit: sample posts and people, and what is changed is kept", async ({ page, openApp, reloadApp }) => {
  await openApp();
  await goTo(page, "Posts");
  await expect(posts(page)).toHaveCount(2);
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(2);
  await addPerson(page);
  await reloadApp();
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(3);
});

test("edits on every tab survive a reload together", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
  await page.getByRole("button", { name: /Emma/ }).click();
  await page.getByTestId("reassign-sheet").getByRole("button", { name: "Olivia" }).click();
  await expect(page.getByRole("button", { name: /Olivia/ })).toBeVisible();

  await goTo(page, "Posts");
  await page.getByTestId("posts-add-fab").click();
  await expect(posts(page)).toHaveCount(3);

  await goTo(page, "Staff");
  await addPerson(page);
  await people(page).filter({ hasText: "Liam" }).click();
  await slots(page, "Bar", "Available").last().click();
  await expect(slots(page, "Bar", "Unavailable")).toHaveCount(1);

  await reloadApp();
  await expect(page.getByRole("button", { name: /Olivia/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Emma/ })).toBeHidden();
  await goTo(page, "Posts");
  await expect(posts(page)).toHaveCount(3);
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(5);
  await people(page).filter({ hasText: "Liam" }).click();
  await expect(slots(page, "Bar", "Unavailable")).toHaveCount(1);
  await expect(slots(page, "Kitchen", "Available")).toHaveCount(2);
});

test("without the browser's database the roster is still kept", async ({ page, openApp, reloadApp }) => {
  await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: undefined }));
  await openApp({ seed: solvableRoster() });
  await goTo(page, "Staff");
  await addPerson(page);
  await reloadApp();
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(5);
});

for (const { title, schemaVersion, message } of [
  {
    title: "data from a newer version",
    schemaVersion: 99,
    message: "This data was saved by a newer version of Tumbleweed",
  },
  {
    title: "data with an unreadable version",
    schemaVersion: "nope",
    message: "This saved data can't be read by this version.",
  },
]) {
  test(`${title}: the app stops, says so, and leaves the data as it was`, async ({ page, openApp }) => {
    const saved = JSON.stringify({ ...solvableRoster(), schemaVersion });
    await openApp({ storage: { [LOCAL_STORAGE_KEY]: saved }, waitForShell: false });
    await expect(newerData(page)).toContainText(message);
    const reloaded = page.waitForEvent("load");
    await newerData(page).getByRole("button", { name: "Refresh" }).click();
    await reloaded;
    await expect(newerData(page)).toContainText(message);
    expect(await page.evaluate((key) => localStorage.getItem(key), LOCAL_STORAGE_KEY)).toBe(saved);
  });
}

test("unreadable data: a notice about the kept copy, and new edits are saved", async ({ page, openApp, reloadApp }) => {
  await openApp({ storage: { [LOCAL_STORAGE_KEY]: '{"rosters":[{"posts":' } });
  await expect(loadNotice(page)).toContainText("A copy of it was kept on this device");
  await loadNotice(page).getByRole("button", { name: "OK" }).click();
  await expect(loadNotice(page)).toBeHidden();
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(2);
  await addPerson(page);
  await reloadApp();
  await expect(loadNotice(page)).toBeHidden();
  await goTo(page, "Staff");
  await expect(people(page)).toHaveCount(3);
});
