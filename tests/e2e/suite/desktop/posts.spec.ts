import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster } from "../seeds";

const HEBREW_POST = "שער ראשי";
const POSTS = ["Kitchen", "Bar", HEBREW_POST];
const STAFF = ["Emma", "Liam", "Olivia", "נועה לוי"];

const posts = (page: Page) => page.locator('[data-card-id^="post-"]');
const post = (page: Page, name: string) => posts(page).filter({ hasText: name });
const shiftCards = (page: Page) => page.locator('[data-card-id^="shift-"]');
const nameField = (page: Page) => page.locator("input[data-pos-id]");
const cell = (page: Page, postIndex: number, shiftIndex: number) =>
  page.locator(`[data-pi="${postIndex}"][data-si="${shiftIndex}"]`);
const selectionBar = (page: Page) => page.getByTestId("bulk-text-line");
const deleteDialog = (page: Page) => page.getByRole("dialog", { name: "Delete this position?" });
const expectPosts = (page: Page, names: string[]) => expect(posts(page)).toContainText(names);

async function openRename(page: Page, name: string) {
  await post(page, name).getByRole("button", { name: "Rename position" }).click();
  return nameField(page);
}

async function chooseFromMenu(page: Page, name: string, item: string) {
  await post(page, name).getByText(name, { exact: true }).click({ button: "right" });
  await page.getByRole("menu", { name: "Post actions" }).getByRole("menuitem", { name: item, exact: true }).click();
}

const askToDelete = (page: Page, name: string) =>
  post(page, name).getByRole("button", { name: "Delete this position?" }).click();

async function deletePost(page: Page, name: string) {
  await askToDelete(page, name);
  await deleteDialog(page).getByRole("button", { name: "Yes, please!" }).click();
  await expect(deleteDialog(page)).toBeHidden();
}

async function selectPosts(page: Page, [first, ...others]: string[]) {
  await chooseFromMenu(page, first, "Select");
  for (const name of others) await post(page, name).getByText(name, { exact: true }).click();
}

test.describe("three positions", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: seedRoster({ staff: STAFF, posts: POSTS, shifts: 1 }) });
  });

  test("add: the new position comes first, ready to be named, and a message names it", async ({ page }) => {
    await page.getByTestId("add-position-button").click();
    await expect(page.getByTestId("toast-stack")).toContainText("Post 4 was added");
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue("Post 4");
    await nameField(page).fill("Terrace");
    await nameField(page).press("Enter");
    await expectPosts(page, ["Terrace", ...POSTS]);
  });

  test("add: Esc in the name field keeps the position with its default name", async ({ page }) => {
    await page.getByTestId("add-position-button").click();
    await nameField(page).fill("Terrace");
    await nameField(page).press("Escape");
    await expect(nameField(page)).toBeHidden();
    await expectPosts(page, ["Post 4", ...POSTS]);
  });

  test("rename: Enter keeps the new name", async ({ page }) => {
    const input = await openRename(page, "Bar");
    await expect(input).toHaveValue("Bar");
    await input.fill("Terrace");
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expectPosts(page, ["Kitchen", "Terrace", HEBREW_POST]);
  });

  test("rename: Esc keeps the old name", async ({ page }) => {
    const input = await openRename(page, HEBREW_POST);
    await input.fill("Terrace");
    await input.press("Escape");
    await expect(input).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("rename: leaving the field keeps the new name", async ({ page }) => {
    const input = await openRename(page, "Bar");
    await input.fill("Terrace");
    await input.blur();
    await expect(input).toBeHidden();
    await expectPosts(page, ["Kitchen", "Terrace", HEBREW_POST]);
  });

  test("rename: a blank name keeps the old one", async ({ page }) => {
    const input = await openRename(page, "Bar");
    await input.fill("   ");
    await input.press("Enter");
    await expect(input).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("rename from the menu: Enter keeps the new name", async ({ page }) => {
    await chooseFromMenu(page, HEBREW_POST, "Rename");
    await expect(nameField(page)).toHaveValue(HEBREW_POST);
    await nameField(page).fill("Terrace");
    await nameField(page).press("Enter");
    await expect(nameField(page)).toBeHidden();
    await expectPosts(page, ["Kitchen", "Bar", "Terrace"]);
  });

  test("rename from the menu: the finished field stays closed when another position is deleted", async ({ page }) => {
    await chooseFromMenu(page, "Bar", "Rename");
    await nameField(page).fill("Terrace");
    await nameField(page).press("Enter");
    await deletePost(page, "Kitchen");
    await expect(posts(page)).toHaveCount(2);
    await expect(nameField(page)).toBeHidden();
  });

  test("delete: asks first, then removes the position", async ({ page }) => {
    await askToDelete(page, "Bar");
    await expect(deleteDialog(page)).toContainText("Once deleted, it can't be undone.");
    await deleteDialog(page).getByRole("button", { name: "Yes, please!" }).click();
    await expect(deleteDialog(page)).toBeHidden();
    await expectPosts(page, ["Kitchen", HEBREW_POST]);
  });

  test("delete: answering No keeps the position", async ({ page }) => {
    await askToDelete(page, "Bar");
    await deleteDialog(page).getByRole("button", { name: "No", exact: true }).click();
    await expect(deleteDialog(page)).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("delete from the menu: Esc keeps the position, Yes removes it", async ({ page }) => {
    await chooseFromMenu(page, "Kitchen", "Delete");
    await deleteDialog(page).press("Escape");
    await expect(deleteDialog(page)).toBeHidden();
    await expectPosts(page, POSTS);
    await chooseFromMenu(page, "Kitchen", "Delete");
    await deleteDialog(page).getByRole("button", { name: "Yes, please!" }).click();
    await expectPosts(page, ["Bar", HEBREW_POST]);
  });

  test("selection: counts the checked positions and deletes them after a confirm", async ({ page }) => {
    await selectPosts(page, ["Kitchen", HEBREW_POST]);
    await expect(selectionBar(page)).toContainText("2 selected");
    await selectionBar(page).getByTestId("bulk-delete").click();
    const dialog = page.getByRole("dialog", { name: "Are you sure you want to delete 2 post(s)?" });
    await dialog.getByRole("button", { name: "Yes, please!" }).click();
    await expectPosts(page, ["Bar"]);
    await expect(selectionBar(page)).toBeHidden();
  });

  test("selection: answering No keeps the positions and the selection", async ({ page }) => {
    await selectPosts(page, ["Kitchen", "Bar"]);
    await selectionBar(page).getByTestId("bulk-delete").click();
    await page.getByRole("dialog").getByRole("button", { name: "No", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expectPosts(page, POSTS);
    await expect(selectionBar(page)).toContainText("2 selected");
  });

  test("selection: a second click unchecks, and unchecking the last one ends it", async ({ page }) => {
    await selectPosts(page, ["Kitchen", "Bar"]);
    await post(page, "Bar").getByText("Bar", { exact: true }).click();
    await expect(selectionBar(page)).toContainText("1 selected");
    await post(page, "Kitchen").getByText("Kitchen", { exact: true }).click();
    await expect(selectionBar(page)).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("selection: All checks every position, cancel clears the selection", async ({ page }) => {
    await selectPosts(page, ["Bar"]);
    await selectionBar(page).getByTestId("bulk-select-all").click();
    await expect(selectionBar(page)).toContainText("3 selected");
    await expect(selectionBar(page).getByTestId("bulk-select-all")).toBeHidden();
    await selectionBar(page).getByRole("button", { name: "Cancel selection" }).click();
    await expect(selectionBar(page)).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("empty state: with every position deleted the roster offers to add one", async ({ page }) => {
    await selectPosts(page, ["Bar"]);
    await selectionBar(page).getByTestId("bulk-select-all").click();
    await selectionBar(page).getByTestId("bulk-delete").click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expect(posts(page)).toHaveCount(0);
    await expect(page.getByTestId("posts-empty")).toContainText(
      "A position is a place or role that needs someone on every shift."
    );
    await page.getByTestId("posts-empty-add").click();
    await expect(page.getByTestId("posts-empty")).toBeHidden();
    await expect(nameField(page)).toHaveValue("Post 1");
  });

  test("added, renamed and deleted positions survive a reload", async ({ page, reloadApp }) => {
    await page.getByTestId("add-position-button").click();
    await nameField(page).fill("Terrace");
    await nameField(page).press("Enter");
    const input = await openRename(page, "Kitchen");
    await input.fill("מטבח");
    await input.press("Enter");
    await deletePost(page, "Bar");
    await expectPosts(page, ["Terrace", "מטבח", HEBREW_POST]);
    await reloadApp();
    await expectPosts(page, ["Terrace", "מטבח", HEBREW_POST]);
  });
});

test("rename in the time view changes the position in every shift", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: STAFF, posts: ["Kitchen", "Bar"], shifts: 2 }) });
  await page.getByRole("button", { name: "Group by time" }).click();
  await shiftCards(page).first().getByTestId("rename-post-post-2").click();
  await nameField(page).fill("Terrace");
  await nameField(page).press("Enter");
  await expect(shiftCards(page).filter({ hasText: "Terrace" })).toHaveCount(2);
  await expect(shiftCards(page).filter({ hasText: "Bar" })).toHaveCount(0);
});

test("adding and deleting positions leaves the others' assignments in place", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({
      staff: STAFF,
      posts: POSTS,
      shifts: 1,
      assignments: { Kitchen: ["Emma"], Bar: ["Liam"], [HEBREW_POST]: ["Olivia"] },
    }),
  });
  await page.getByTestId("add-position-button").click();
  await nameField(page).press("Enter");
  await expect(cell(page, 0, 0)).toContainText("click to assign");
  await expect(post(page, "Kitchen")).toContainText("Emma");
  await deletePost(page, "Kitchen");
  await expect(post(page, "Bar")).toContainText("Liam");
  await expect(post(page, HEBREW_POST)).toContainText("Olivia");
  await expect(page.locator("[data-pi]").filter({ hasText: "Emma" })).toHaveCount(0);
});
