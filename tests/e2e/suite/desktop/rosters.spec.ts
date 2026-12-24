import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster, solvableRoster } from "../seeds";

const tabs = (page: Page) => page.getByRole("tablist", { name: "Rosters" }).getByRole("tab");
const tab = (page: Page, name: string) => tabs(page).filter({ hasText: name });
const addRoster = (page: Page) => page.getByRole("button", { name: "Add roster" });
const menuItem = (page: Page, name: string) => page.getByRole("menuitem", { name });
const nameInput = (page: Page) => tabs(page).getByRole("textbox", { name: "Rename" });
const post = (page: Page, name: string) => page.getByTestId("roster-region").getByText(name, { exact: true });
const cell = (page: Page, postIndex: number, shift: number) =>
  page.getByTestId("roster-region").locator(`[data-pi="${postIndex}"][data-si="${shift}"]`);

async function expectOpen(page: Page, name: string) {
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).and(page.locator('[aria-selected="true"]'))).toHaveCount(1);
}

async function chooseFromOpenTab(page: Page, item: string) {
  await page.getByRole("button", { name: "Roster actions" }).click();
  await menuItem(page, item).click();
}

async function assign(page: Page, postIndex: number, shift: number, name: string) {
  await cell(page, postIndex, shift).click();
  await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option", { name }).click();
  await expect(cell(page, postIndex, shift)).toContainText(name);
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
    await expect(tabs(page)).toHaveText(["Weekday", "Weekend"]);
    await expectOpen(page, "Weekday");
    await expect(cell(page, 0, 0)).toContainText("Emma");

    await tab(page, "Weekend").click();
    await expectOpen(page, "Weekend");
    await expect(post(page, "Terrace")).toBeVisible();
    await expect(post(page, "Kitchen")).toBeHidden();
    await expect(cell(page, 0, 0)).toContainText("click to assign");
    await expect(cell(page, 0, 1)).toContainText("Liam");
    await expect(page.getByTestId("staff-member")).toHaveCount(4);
  });

  test("switch: the arrow keys, Home and End move between the tabs", async ({ page }) => {
    await tab(page, "Weekday").focus();
    await page.keyboard.press("ArrowRight");
    await expectOpen(page, "Weekend");
    await expect(tab(page, "Weekend")).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expectOpen(page, "Weekday");
    await page.keyboard.press("End");
    await expectOpen(page, "Weekend");
    await page.keyboard.press("Home");
    await expectOpen(page, "Weekday");
  });

  test("an edit in one roster does not touch the other, and both survive a reload", async ({ page, reloadApp }) => {
    await tab(page, "Weekend").click();
    await assign(page, 0, 0, "Olivia");
    await page.getByTestId("add-position-button").click();
    await expect(post(page, "Terrace")).toBeVisible();
    await expect(page.getByTestId("schedule-stats")).toContainText("2");

    await reloadApp();
    await expectOpen(page, "Weekend");
    await expect(cell(page, 0, 0).or(cell(page, 1, 0)).filter({ hasText: "Olivia" })).toBeVisible();
    await tab(page, "Weekday").click();
    await expect(cell(page, 0, 0)).toContainText("Emma");
    await expect(page.getByTestId("roster-region").getByText("Olivia")).toBeHidden();
    await expect(post(page, "Bar")).toBeVisible();
  });

  test("availability is kept per roster", async ({ page, reloadApp }) => {
    const cells = page.getByTestId("availability-cell");
    await page.getByTestId("staff-member").filter({ hasText: "Liam" }).click();
    await cells.first().click();
    await expect(cells.first()).toHaveAttribute("data-available", "none");
    await tab(page, "Weekend").click();
    await expect(page.getByRole("button", { name: /^Terrace, .*: Available$/ })).toHaveCount(2);
    await tab(page, "Weekday").click();
    await expect(cells.first()).toHaveAttribute("data-available", "none");
    await reloadApp();
    await page.getByTestId("staff-member").filter({ hasText: "Liam" }).click();
    await expect(cells.first()).toHaveAttribute("data-available", "none");
    await expect(cells.nth(1)).toHaveAttribute("data-available", "all");
  });

  test("rename: Enter keeps the new name, also after a reload", async ({ page, reloadApp }) => {
    await chooseFromOpenTab(page, "Rename");
    await expect(nameInput(page)).toHaveValue("Weekday");
    await nameInput(page).fill("Summer");
    await nameInput(page).press("Enter");
    await expect(tabs(page)).toHaveText(["Summer", "Weekend"]);
    await reloadApp();
    await expect(tabs(page)).toHaveText(["Summer", "Weekend"]);
  });

  test("rename: a click elsewhere also keeps the new name", async ({ page }) => {
    await chooseFromOpenTab(page, "Rename");
    await nameInput(page).fill("Summer");
    await page.getByTestId("availability-placeholder").click();
    await expect(tabs(page)).toHaveText(["Summer", "Weekend"]);
  });

  test("rename: Esc and an empty name keep the old name", async ({ page }) => {
    await chooseFromOpenTab(page, "Rename");
    await nameInput(page).fill("Summer");
    await nameInput(page).press("Escape");
    await expect(tabs(page)).toHaveText(["Weekday", "Weekend"]);
    await chooseFromOpenTab(page, "Rename");
    await nameInput(page).fill("   ");
    await nameInput(page).press("Enter");
    await expect(nameInput(page)).toBeHidden();
    await expect(tabs(page)).toHaveText(["Weekday", "Weekend"]);
  });

  test("a right click renames another roster without opening it", async ({ page }) => {
    await tab(page, "Weekend").click({ button: "right" });
    await page.getByRole("menu", { name: "Weekend" }).getByRole("menuitem", { name: "Rename" }).click();
    await nameInput(page).fill("Holiday");
    await nameInput(page).press("Enter");
    await expect(tabs(page)).toHaveText(["Weekday", "Holiday"]);
    await expectOpen(page, "Weekday");
  });

  test("the roster menu closes on Esc and on a click elsewhere", async ({ page }) => {
    await page.getByRole("button", { name: "Roster actions" }).click();
    await expect(menuItem(page, "Rename")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menuItem(page, "Rename")).toBeHidden();
    await page.getByRole("button", { name: "Roster actions" }).click();
    await page.getByTestId("availability-placeholder").click();
    await expect(menuItem(page, "Rename")).toBeHidden();
  });

  test("delete the open roster: asks by name, then opens the one that is left, for good", async ({
    page,
    reloadApp,
  }) => {
    await chooseFromOpenTab(page, "Delete");
    const dialog = page.getByRole("dialog", { name: 'Delete the roster "Weekday"?' });
    await dialog.getByRole("button", { name: "Delete roster" }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs(page)).toHaveText(["Weekend"]);
    await expectOpen(page, "Weekend");
    await expect(cell(page, 0, 1)).toContainText("Liam");
    await reloadApp();
    await expect(tabs(page)).toHaveText(["Weekend"]);
    await expect(post(page, "Terrace")).toBeVisible();
  });

  test("delete another roster: the open one stays open", async ({ page }) => {
    await tab(page, "Weekend").click({ button: "right" });
    await menuItem(page, "Delete").click();
    await page.getByTestId("roster-delete-confirm").click();
    await expect(tabs(page)).toHaveText(["Weekday"]);
    await expect(cell(page, 0, 0)).toContainText("Emma");
  });

  test("delete: cancel keeps both rosters", async ({ page }) => {
    await chooseFromOpenTab(page, "Delete");
    const dialog = page.getByRole("dialog", { name: 'Delete the roster "Weekday"?' });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(tabs(page)).toHaveText(["Weekday", "Weekend"]);
    await expect(cell(page, 0, 0)).toContainText("Emma");
  });
});

test("add: a new roster opens with the same posts and nobody assigned", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableRoster({ name: "Weekday", assignments: { Kitchen: ["Emma"] } }) });
  await addRoster(page).click();
  await expect(tabs(page)).toHaveText(["Weekday", "roster 2"]);
  await expectOpen(page, "roster 2");
  await expect(post(page, "Kitchen")).toBeVisible();
  await expect(post(page, "Bar")).toBeVisible();
  await expect(page.getByTestId("roster-region").getByText("Emma")).toBeHidden();
  await reloadApp();
  await expectOpen(page, "roster 2");
  await tab(page, "Weekday").click();
  await expect(cell(page, 0, 0)).toContainText("Emma");
});

test("the only roster can be renamed but not deleted", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await expect(tabs(page)).toHaveText(["roster"]);
  await page.getByRole("button", { name: "Roster actions" }).click();
  await expect(menuItem(page, "Rename")).toBeVisible();
  await expect(menuItem(page, "Delete")).toBeHidden();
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
  await addRoster(page).click();
  await expect(tabs(page)).toHaveText(["One", "Two", "Three", "Four", "roster 5"]);
  await expect(addRoster(page)).toBeHidden();
  await chooseFromOpenTab(page, "Delete");
  await page.getByTestId("roster-delete-confirm").click();
  await expect(tabs(page)).toHaveCount(4);
  await expect(addRoster(page)).toBeVisible();
});
