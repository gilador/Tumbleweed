import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster, solvableRoster } from "../seeds";

const people = (page: Page) => page.getByTestId("staff-member");
const person = (page: Page, name: string) => people(page).filter({ hasText: name });
const selected = (page: Page) => page.getByRole("listbox", { name: "Staff" }).getByRole("option", { selected: true });
const selectionBar = (page: Page) => page.getByTestId("bulk-text-line");
const post = (page: Page, name: string) => page.getByTestId("roster-region").getByText(name, { exact: true });
const shiftSettings = (page: Page) => page.getByRole("heading", { name: "Shift Configuration" });
const maximise = (page: Page) => page.getByTestId("roster-maximize-toggle");
const selectAll = (page: Page) => page.keyboard.press("ControlOrMeta+a");
const escape = (page: Page) => page.keyboard.press("Escape");

async function openRowMenu(page: Page, name: string) {
  await person(page, name).click();
  // hovering an item focuses it, so keep the mouse away from where the menu opens
  await page.mouse.move(0, 0);
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Staff actions" });
  await expect(menu).toBeVisible();
  return menu;
}

async function selectAllPosts(page: Page) {
  await post(page, "Kitchen").click();
  await selectAll(page);
  await expect(selectionBar(page)).toContainText("2 selected");
}

test("Ctrl/Cmd+A with no posts selects nothing", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: ["Emma"], posts: [] }) });
  await page.getByTestId("posts-empty-add").focus();
  await selectAll(page);
  await expect(page.getByTestId("posts-empty")).toBeVisible();
  await expect(selectionBar(page)).toBeHidden();
});

test.describe("a team of four on two posts", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster() });
  });

  test("Ctrl/Cmd+A in the schedule selects every post, and nobody", async ({ page }) => {
    await selectAllPosts(page);
    await expect(selected(page)).toHaveCount(0);
  });

  test("Ctrl/Cmd+A in the staff area selects everyone, and no posts", async ({ page }) => {
    await person(page, "Liam").click();
    await selectAll(page);
    await expect(selected(page)).toHaveCount(4);
    await expect(selectionBar(page)).toBeHidden();
  });

  test("Ctrl/Cmd+A moves the selection from the posts to the staff", async ({ page }) => {
    await selectAllPosts(page);
    await person(page, "Liam").click();
    await selectAll(page);
    await expect(selected(page)).toHaveCount(4);
    await expect(selectionBar(page)).toBeHidden();
  });

  test("Ctrl/Cmd+A elsewhere on the page selects no posts and no people", async ({ page }) => {
    await page.getByRole("heading", { name: "Tumbleweed", exact: true }).click();
    await selectAll(page);
    await post(page, "Kitchen").hover();
    await expect(selectionBar(page)).toBeHidden();
    await expect(selected(page)).toHaveCount(0);
  });

  test("Ctrl/Cmd+A while typing a name selects the text, not the staff", async ({ page }) => {
    await person(page, "Liam").getByRole("button", { name: "Edit name" }).click();
    const input = people(page).getByRole("textbox");
    await input.press("End");
    await selectAll(page);
    await page.keyboard.type("Noah");
    await expect(input).toHaveValue("Noah");
    await expect(selected(page)).toHaveCount(0);
  });

  test("Esc clears the staff selection and shows no one's availability", async ({ page }) => {
    await person(page, "Liam").click();
    await selectAll(page);
    await expect(selected(page)).toHaveCount(4);
    await escape(page);
    await expect(selected(page)).toHaveCount(0);
    await expect(page.getByTestId("availability-placeholder")).toBeVisible();
  });

  test("Esc leaves the posts selection", async ({ page }) => {
    await selectAllPosts(page);
    await escape(page);
    await expect(selectionBar(page)).toBeHidden();
  });

  test("Esc backs out one level at a time: shift settings, then the selection, then the maximised roster", async ({
    page,
  }) => {
    await maximise(page).click();
    await selectAllPosts(page);
    await page.getByTestId("shift-settings-button").click();
    await expect(shiftSettings(page)).toBeVisible();

    await escape(page);
    await expect(shiftSettings(page)).toBeHidden();
    await expect(selectionBar(page)).toContainText("2 selected");
    await expect(maximise(page)).toHaveAttribute("aria-pressed", "true");

    await escape(page);
    await expect(selectionBar(page)).toBeHidden();
    await expect(maximise(page)).toHaveAttribute("aria-pressed", "true");

    await escape(page);
    await expect(maximise(page)).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("staff-row")).toBeVisible();
  });

  test("Esc in a question closes only the question", async ({ page }) => {
    await selectAllPosts(page);
    await selectionBar(page).getByRole("button", { name: "Delete 2" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await escape(page);
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(selectionBar(page)).toContainText("2 selected");
    await expect(post(page, "Kitchen")).toBeVisible();
  });

  test("Esc in a menu or a picker closes only that", async ({ page }) => {
    await person(page, "Liam").click();

    await person(page, "Olivia").click({ button: "right" });
    await expect(page.getByRole("menu", { name: "Staff actions" })).toBeVisible();
    await escape(page);
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(selected(page)).toContainText(["Liam"]);

    await page.getByRole("button", { name: "click to assign" }).first().click();
    await expect(page.getByRole("dialog", { name: "Assign worker" })).toBeVisible();
    await escape(page);
    await expect(page.getByRole("dialog", { name: "Assign worker" })).toBeHidden();
    await expect(selected(page)).toContainText(["Liam"]);

    await page.getByRole("button", { name: "User menu" }).click();
    await expect(page.getByRole("link", { name: "Source Code" })).toBeVisible();
    await escape(page);
    await expect(page.getByRole("link", { name: "Source Code" })).toBeHidden();
    await expect(selected(page)).toContainText(["Liam"]);
  });

  test("Esc in the staff search clears the text, then closes the search, and keeps the selection", async ({ page }) => {
    await person(page, "Liam").click();
    await page.getByTestId("staff-search-toggle").click();
    const search = page.getByTestId("staff-search-input");
    await search.fill("Li");
    await escape(page);
    await expect(search).toHaveValue("");
    await expect(people(page)).toHaveCount(4);
    await escape(page);
    await expect(search).toBeHidden();
    await expect(selected(page)).toContainText(["Liam"]);
  });

  test("Esc while renaming a person keeps the selection", async ({ page }) => {
    await person(page, "Liam").click();
    await person(page, "Olivia").getByRole("button", { name: "Edit name" }).click();
    await expect(people(page).getByRole("textbox")).toBeFocused();
    await escape(page);
    await expect(people(page).getByRole("textbox")).toBeHidden();
    await expect(selected(page)).toContainText(["Liam"]);
  });

  test("Esc in the time picker closes the picker and leaves the shift settings open", async ({ page }) => {
    await page.getByTestId("shift-settings-button").click();
    await page.getByRole("button", { name: "Start 08:00" }).click();
    await expect(page.getByTestId("time-input-hours")).toBeVisible();
    await escape(page);
    await expect(page.getByTestId("time-input-hours")).toBeHidden();
    await expect(shiftSettings(page)).toBeVisible();
  });

  test("Shift+F10 opens the row menu, and the arrows and Enter choose from it", async ({ page }) => {
    const menu = await openRowMenu(page, "Liam");
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("menuitem", { name: "Delete" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Delete Liam?" })).toBeVisible();
  });

  test("Shift+F10 puts the focus on the first item of the row menu", async ({ page }) => {
    const menu = await openRowMenu(page, "Liam");
    await expect(menu.getByRole("menuitem", { name: "Select" })).toBeFocused();
  });

  test("Esc in the row menu gives the focus back to the row", async ({ page }) => {
    const menu = await openRowMenu(page, "Liam");
    await expect(menu.getByRole("menuitem", { name: "Select" })).toBeFocused();
    await escape(page);
    await expect(menu).toBeHidden();
    await page.keyboard.press("Shift+F10");
    await expect(menu).toBeVisible();
  });
});
