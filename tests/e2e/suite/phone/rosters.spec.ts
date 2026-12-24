import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster, solvableRoster } from "../seeds";

const goTo = (page: Page, tab: string) => page.getByRole("navigation").getByRole("button", { name: tab }).click();
const switcher = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const menu = (page: Page) => page.getByRole("menu");
const addRoster = (page: Page) => menu(page).getByRole("button", { name: "Add roster" });
const renameButtons = (page: Page) => menu(page).getByRole("button", { name: /^Rename roster: / });
const posts = (page: Page) => page.getByTestId(/^post-requirements-/);

async function openMenu(page: Page, current: string) {
  await switcher(page, current).click();
  await expect(menu(page)).toBeVisible();
}

const expectRosters = (page: Page, names: string[]) =>
  expect
    .poll(() => renameButtons(page).evaluateAll((all) => all.map((b) => b.getAttribute("aria-label"))))
    .toEqual(names.map((name) => `Rename roster: ${name}`));

async function switchTo(page: Page, from: string, to: string) {
  await openMenu(page, from);
  await menu(page).getByRole("button", { name: to, exact: true }).click();
  await expect(menu(page)).toBeHidden();
  await expect(switcher(page, to)).toBeVisible();
}

async function startRename(page: Page, name: string) {
  await menu(page).getByRole("button", { name: `Rename roster: ${name}` }).click();
  return menu(page).getByRole("textbox");
}

test.describe("two rosters", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({
      seed: solvableRoster({
        name: "Weekday",
        assignments: { Kitchen: ["Emma"] },
        rosters: [{ name: "Weekend", posts: ["Terrace"], assignments: { Terrace: [null, "Liam"] } }],
      }),
    });
  });

  test("switch: each roster shows its own posts and assignments, with the same staff", async ({ page }) => {
    await expect(page.getByRole("button", { name: "Kitchen" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Emma/ })).toBeVisible();
    await switchTo(page, "Weekday", "Weekend");
    await expect(page.getByRole("button", { name: "Terrace" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Kitchen" })).toBeHidden();
    await expect(page.getByRole("button", { name: /Liam/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Emma/ })).toBeHidden();
    await goTo(page, "Staff");
    await expect(page.locator("[data-staff-row-id]")).toHaveCount(4);
  });

  test("an edit in one roster does not touch the other, and both survive a reload", async ({ page, reloadApp }) => {
    await switchTo(page, "Weekday", "Weekend");
    await goTo(page, "Posts");
    await page.getByTestId("posts-add-fab").click();
    await expect(posts(page)).toHaveCount(2);
    await reloadApp();
    await expect(switcher(page, "Weekend")).toBeVisible();
    await goTo(page, "Posts");
    await expect(posts(page)).toHaveCount(2);
    await expect(posts(page).filter({ hasText: "Terrace" })).toBeVisible();
    await switchTo(page, "Weekend", "Weekday");
    await expect(posts(page)).toContainText(["Kitchen", "Bar"]);
  });

  test("availability is kept per roster, and can be switched on the person's screen", async ({ page }) => {
    await goTo(page, "Staff");
    await page.locator("[data-staff-row-id]").filter({ hasText: "Liam" }).click();
    await page.getByRole("button", { name: /^Kitchen \d\/\d/ }).click();
    await expect(page.getByRole("button", { name: /^Kitchen \d\/\d/ })).toContainText("0/2");
    await openMenu(page, "Weekday (2)");
    await menu(page).getByRole("button", { name: "Weekend", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Terrace \d\/\d/ })).toContainText("2/2");
    await openMenu(page, "Weekend (2)");
    await menu(page).getByRole("button", { name: "Weekday", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Kitchen \d\/\d/ })).toContainText("0/2");
  });

  test("rename: Enter keeps the new name, also after a reload", async ({ page, reloadApp }) => {
    await openMenu(page, "Weekday");
    const input = await startRename(page, "Weekday");
    await expect(input).toHaveValue("Weekday");
    await input.fill("Summer");
    await input.press("Enter");
    await expectRosters(page, ["Summer", "Weekend"]);
    await reloadApp();
    await expect(switcher(page, "Summer")).toBeVisible();
  });

  test("rename: the check keeps the new name, also of a roster that is not open", async ({ page }) => {
    await openMenu(page, "Weekday");
    await (await startRename(page, "Weekend")).fill("Holiday");
    await menu(page).getByRole("button", { name: "Save" }).click();
    await expectRosters(page, ["Weekday", "Holiday"]);
    await expect(switcher(page, "Weekday").first()).toBeVisible();
  });

  test("rename: Esc and the X keep the old name", async ({ page }) => {
    await openMenu(page, "Weekday");
    const input = await startRename(page, "Weekday");
    await input.fill("Summer");
    await input.press("Escape");
    await expectRosters(page, ["Weekday", "Weekend"]);
    await (await startRename(page, "Weekday")).fill("Summer");
    await menu(page).getByRole("button", { name: "Cancel" }).click();
    await expectRosters(page, ["Weekday", "Weekend"]);
  });

  test("rename: an empty name keeps the old name", async ({ page }) => {
    await openMenu(page, "Weekday");
    const input = await startRename(page, "Weekday");
    await input.fill("   ");
    await input.press("Enter");
    await expectRosters(page, ["Weekday", "Weekend"]);
  });

  test("the menu closes on a tap elsewhere and with the phone's back button", async ({ page }) => {
    await openMenu(page, "Weekday");
    await page.getByRole("img", { name: "Tumbleweed" }).click();
    await expect(menu(page)).toBeHidden();
    await openMenu(page, "Weekday");
    await page.goBack();
    await expect(menu(page)).toBeHidden();
    await expect(page.getByRole("navigation")).toBeVisible();
  });

  test("delete the open roster: asks by name, then opens the one that is left, for good", async ({
    page,
    reloadApp,
  }) => {
    await openMenu(page, "Weekday");
    await menu(page).getByRole("button", { name: "Delete roster: Weekday" }).click();
    const dialog = page.getByRole("dialog", { name: 'Delete the roster "Weekday"?' });
    await dialog.getByRole("button", { name: "Delete roster" }).click();
    await expect(dialog).toBeHidden();
    await expect(switcher(page, "Weekend")).toBeVisible();
    await expect(page.getByRole("button", { name: "Terrace" })).toBeVisible();
    await reloadApp();
    await openMenu(page, "Weekend");
    await expectRosters(page, ["Weekend"]);
  });

  test("delete: Cancel and the phone's back button keep both rosters", async ({ page }) => {
    const dialog = page.getByRole("dialog", { name: 'Delete the roster "Weekend"?' });
    await openMenu(page, "Weekday");
    await menu(page).getByRole("button", { name: "Delete roster: Weekend" }).click();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await openMenu(page, "Weekday");
    await expectRosters(page, ["Weekday", "Weekend"]);
    await menu(page).getByRole("button", { name: "Delete roster: Weekend" }).click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await openMenu(page, "Weekday");
    await expectRosters(page, ["Weekday", "Weekend"]);
  });
});

test("add: the new roster joins the list with the same posts and nobody assigned", async ({
  page,
  openApp,
  reloadApp,
}) => {
  await openApp({ seed: solvableRoster({ name: "Weekday", assignments: { Kitchen: ["Emma"] } }) });
  await openMenu(page, "Weekday");
  await addRoster(page).click();
  await expectRosters(page, ["Weekday", "roster 2"]);
  await menu(page).getByRole("button", { name: "roster 2", exact: true }).click();
  await expect(switcher(page, "roster 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Kitchen" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Emma/ })).toBeHidden();
  await reloadApp();
  await switchTo(page, "roster 2", "Weekday");
  await expect(page.getByRole("button", { name: /Emma/ })).toBeVisible();
});

test("the only roster can be renamed but not deleted", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster({ name: "Weekday" }) });
  await openMenu(page, "Weekday");
  await expectRosters(page, ["Weekday"]);
  await expect(menu(page).getByRole("button", { name: /^Delete roster/ })).toHaveCount(0);
});

test("five rosters at most: adding stops there and is offered again after a delete", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({
      name: "One",
      staff: ["Emma", "Liam"],
      posts: ["Kitchen"],
      rosters: ["Two", "Three", "Four"].map((name) => ({ name, posts: ["Kitchen"] })),
    }),
  });
  await openMenu(page, "One");
  await addRoster(page).click();
  await expectRosters(page, ["One", "Two", "Three", "Four", "roster 5"]);
  await expect(addRoster(page)).toBeHidden();
  await menu(page).getByRole("button", { name: "Delete roster: Two" }).click();
  await page.getByTestId("roster-delete-confirm").click();
  await openMenu(page, "One");
  await expectRosters(page, ["One", "Three", "Four", "roster 5"]);
  await expect(addRoster(page)).toBeVisible();
});
