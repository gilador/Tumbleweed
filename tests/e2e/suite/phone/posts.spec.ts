import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster } from "../seeds";

const HEBREW_POST = "שער ראשי";
const POSTS = ["Kitchen", "Bar", HEBREW_POST];
const STAFF = ["Emma", "Liam", "Olivia", "נועה לוי"];

const posts = (page: Page) => page.getByTestId(/^post-requirements-/);
const row = (page: Page, name: string) => posts(page).filter({ hasText: name }).locator("..");
const nameField = (page: Page) => page.getByRole("textbox");
const expectPosts = (page: Page, names: string[]) => expect(posts(page)).toContainText(names);

const openTab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name }).click();
const askToDelete = (page: Page, name: string) => row(page, name).getByRole("button", { name: "Delete", exact: true }).click();

async function openRename(page: Page, name: string) {
  await row(page, name).getByRole("button", { name: "Rename position" }).click();
  await expect(nameField(page)).toHaveValue(name);
}

async function deletePost(page: Page, name: string) {
  await askToDelete(page, name);
  await row(page, name).getByRole("button", { name: "Confirm position deletion" }).click();
}

test.describe("three posts", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: seedRoster({ staff: STAFF, posts: POSTS, shifts: 1 }) });
    await openTab(page, "Posts");
  });

  test("add: the new post comes first and a message names it", async ({ page }) => {
    await page.getByRole("button", { name: "Add Post" }).click();
    await expectPosts(page, ["Post 4", ...POSTS]);
    await expect(page.getByTestId("toast-stack")).toContainText("Post 4 was added");
  });

  test("rename: Enter keeps the new name", async ({ page }) => {
    await openRename(page, "Bar");
    await nameField(page).fill("Terrace");
    await nameField(page).press("Enter");
    await expect(nameField(page)).toBeHidden();
    await expectPosts(page, ["Kitchen", "Terrace", HEBREW_POST]);
  });

  test("rename: Esc keeps the old name", async ({ page }) => {
    await openRename(page, HEBREW_POST);
    await nameField(page).fill("Terrace");
    await nameField(page).press("Escape");
    await expect(nameField(page)).toBeHidden();
    await expectPosts(page, POSTS);
  });

  test("rename: the check button keeps the new name, the X button the old one", async ({ page }) => {
    await openRename(page, "Bar");
    await nameField(page).fill("Terrace");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expectPosts(page, POSTS);
    await openRename(page, "Bar");
    await nameField(page).fill("Terrace");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expectPosts(page, ["Kitchen", "Terrace", HEBREW_POST]);
  });

  test("rename: a blank name is not accepted", async ({ page }) => {
    await openRename(page, "Bar");
    await nameField(page).fill("   ");
    await nameField(page).press("Enter");
    await expect(nameField(page)).toBeVisible();
    await nameField(page).press("Escape");
    await expectPosts(page, POSTS);
  });

  test("delete: asks first, then removes the post", async ({ page }) => {
    await askToDelete(page, "Bar");
    await expectPosts(page, POSTS);
    await row(page, "Bar").getByRole("button", { name: "Confirm position deletion" }).click();
    await expectPosts(page, ["Kitchen", HEBREW_POST]);
  });

  test("delete: cancel keeps the post", async ({ page }) => {
    await askToDelete(page, "Bar");
    await row(page, "Bar").getByRole("button", { name: "Cancel position deletion" }).click();
    await expect(row(page, "Bar").getByRole("button", { name: "Delete", exact: true })).toBeVisible();
    await expectPosts(page, POSTS);
  });

  test("empty state: with every post deleted the tab says how to add one", async ({ page }) => {
    for (const name of POSTS) await deletePost(page, name);
    await expect(posts(page)).toHaveCount(0);
    await expect(page.getByText("No posts yet")).toBeVisible();
    await expect(page.getByText("Tap + to add your first post")).toBeVisible();
    await page.getByRole("button", { name: "Add Post" }).click();
    await expectPosts(page, ["Post 1"]);
    await expect(page.getByText("No posts yet")).toBeHidden();
  });

  test("empty state: the roster has no rows until a post is added", async ({ page }) => {
    for (const name of POSTS) await deletePost(page, name);
    await openTab(page, "Assignments");
    await expect(page.getByTestId("assignments-summary")).toContainText("Posts: 0");
    await expect(page.getByTestId("roster-group-toggle")).toBeHidden();
  });

  test("added, renamed and deleted posts survive a reload", async ({ page, reloadApp }) => {
    await page.getByRole("button", { name: "Add Post" }).click();
    await openRename(page, "Kitchen");
    await nameField(page).fill("מטבח");
    await nameField(page).press("Enter");
    await deletePost(page, "Bar");
    await expectPosts(page, ["Post 4", "מטבח", HEBREW_POST]);
    await reloadApp();
    await openTab(page, "Posts");
    await expectPosts(page, ["Post 4", "מטבח", HEBREW_POST]);
  });
});

test("adding and deleting posts leaves the others' assignments in place", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({
      staff: STAFF,
      posts: POSTS,
      shifts: 1,
      assignments: { Kitchen: ["Emma"], Bar: ["Liam"], [HEBREW_POST]: ["Olivia"] },
    }),
  });
  await openTab(page, "Posts");
  await page.getByRole("button", { name: "Add Post" }).click();
  await deletePost(page, "Kitchen");
  await expectPosts(page, ["Post 4", "Bar", HEBREW_POST]);
  await openTab(page, "Assignments");
  await expect(page.getByRole("button", { name: /^\d\d:\d\d → / })).toContainText(["Unassigned", "Liam", "Olivia"]);
});
