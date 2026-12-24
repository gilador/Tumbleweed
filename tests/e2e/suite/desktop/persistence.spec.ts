import type { Page } from "@playwright/test";
import { LOCAL_STORAGE_KEY, UNREADABLE_BACKUP_PREFIX } from "../../../../src/lib/localStorageUtils";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const people = (page: Page) => page.getByTestId("staff-member");
const post = (page: Page, name: string) => page.getByTestId("roster-region").getByText(name, { exact: true });
const firstCell = (page: Page) => page.getByTestId("roster-region").locator('[data-pi="0"][data-si="0"]');
const newerData = (page: Page) => page.getByRole("alertdialog");
const loadNotice = (page: Page) => page.getByRole("dialog", { name: "Your saved roster could not be opened" });
const oldCopy = (page: Page) => page.evaluate((key) => localStorage.getItem(key), LOCAL_STORAGE_KEY);

/** Everything in the app's own database: key -> value as JSON. */
const database = (page: Page) =>
  page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await done(indexedDB.open("tumbleweed", 1));
    const store = db.transaction("kv").objectStore("kv");
    const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
    db.close();
    return Object.fromEntries(keys.map((key, i) => [String(key), JSON.stringify(values[i])]));
  });

async function addPerson(page: Page) {
  const before = await people(page).count();
  await page.getByTestId("staff-add").click();
  await expect(people(page)).toHaveCount(before + 1);
}

test("first visit: sample posts and people, and what is changed is kept", async ({ page, openApp, reloadApp }) => {
  await openApp();
  await expect(people(page)).toHaveCount(2);
  await expect(post(page, "עמדה 1")).toBeVisible();
  await expect(post(page, "עמדה 2")).toBeVisible();
  await expect(loadNotice(page)).toBeHidden();
  await addPerson(page);
  await reloadApp();
  await expect(people(page)).toHaveCount(3);
});

test("edits of every kind survive a reload together", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableRoster() });
  await firstCell(page).click();
  await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option", { name: "Olivia" }).click();
  await expect(firstCell(page)).toContainText("Olivia");

  await people(page).filter({ hasText: "Liam" }).click();
  const slot = page.getByRole("button", { name: /^Bar, .*: (Una|A)vailable$/ }).last();
  await slot.click();
  await expect(slot).toHaveAttribute("data-available", "none");

  await post(page, "Bar").hover();
  await page.getByRole("button", { name: "Rename position" }).last().click();
  const name = page.getByTestId("roster-region").getByRole("textbox");
  await name.fill("Terrace");
  await name.press("Enter");
  await expect(post(page, "Terrace")).toBeVisible();
  await addPerson(page);

  await reloadApp();
  await expect(firstCell(page)).toContainText("Olivia");
  await expect(post(page, "Terrace")).toBeVisible();
  await expect(post(page, "Bar")).toBeHidden();
  await expect(people(page)).toHaveCount(5);
  await people(page).filter({ hasText: "Liam" }).click();
  await expect(page.getByRole("button", { name: /^Terrace, .*: Unavailable$/ })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^Kitchen, .*: Available$/ })).toHaveCount(2);
});

test("a second tab opened later shows the same roster", async ({ page, context, openApp, waitForSaved }) => {
  await openApp({ seed: solvableRoster() });
  await addPerson(page);
  await waitForSaved();
  const second = await context.newPage();
  await second.goto("/");
  await expect(people(second)).toHaveCount(5);
});

test("without the browser's database the roster is still kept", async ({ page, openApp, reloadApp }) => {
  await page.addInitScript(() => Object.defineProperty(window, "indexedDB", { value: undefined }));
  await openApp({ seed: solvableRoster() });
  await addPerson(page);
  await reloadApp();
  await expect(people(page)).toHaveCount(5);
});

test("a roster saved by the first versions of the app still opens", async ({ page, openApp, reloadApp }) => {
  const { rosters, userShiftData } = solvableRoster({ assignments: { Kitchen: ["Emma"] } });
  const { posts, hours, assignments, startTime, endTime } = rosters[0];
  const old = { posts, hours, assignments, startTime, endTime, userShiftData, hasInitialized: true };
  await openApp({ storage: { [LOCAL_STORAGE_KEY]: JSON.stringify(old) } });
  await expect(firstCell(page)).toContainText("Emma");
  await expect(people(page)).toHaveCount(4);
  await addPerson(page);
  await reloadApp();
  await expect(firstCell(page)).toContainText("Emma");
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
    expect(await oldCopy(page)).toBe(saved);
    expect(await database(page)).toEqual({});
  });
}

test("unreadable data: a notice, a kept copy, and new edits are saved", async ({ page, openApp, reloadApp }) => {
  const broken = '{"rosters":[{"posts":';
  await openApp({ storage: { [LOCAL_STORAGE_KEY]: broken } });
  await expect(loadNotice(page)).toContainText("A copy of it was kept on this device");
  await loadNotice(page).getByRole("button", { name: "OK" }).click();
  await expect(loadNotice(page)).toBeHidden();
  const copies = Object.entries(await database(page)).filter(([key]) => key.startsWith(UNREADABLE_BACKUP_PREFIX));
  expect(copies).toHaveLength(1);
  expect(JSON.parse(copies[0][1])).toMatchObject({ localStorage: broken });

  await expect(people(page)).toHaveCount(2);
  await addPerson(page);
  await reloadApp();
  await expect(people(page)).toHaveCount(3);
  await expect(loadNotice(page)).toBeHidden();
});

test("unreadable data that cannot be copied: the notice says so, and nothing is written over it", async ({
  page,
  openApp,
  reloadApp,
}) => {
  await page.addInitScript((prefix) => {
    const refuse = (key: unknown) => {
      if (String(key).startsWith(prefix)) throw new Error("storage is full");
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      refuse(key);
      return put.call(this, value, key);
    };
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      refuse(key);
      setItem.call(this, key, value);
    };
  }, UNREADABLE_BACKUP_PREFIX);
  const broken = '{"rosters":[{"posts":';
  await openApp({ storage: { [LOCAL_STORAGE_KEY]: broken } });
  await expect(loadNotice(page)).toContainText("nothing will be saved on this device");
  await loadNotice(page).getByRole("button", { name: "OK" }).click();
  await addPerson(page);
  await reloadApp();
  await expect(loadNotice(page)).toBeVisible();
  expect(await oldCopy(page)).toBe(broken);
});
