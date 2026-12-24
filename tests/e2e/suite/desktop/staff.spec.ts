import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, seedRoster, solvableRoster } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];

const people = (page: Page) => page.getByTestId("staff-member");
const person = (page: Page, name: string) => people(page).filter({ hasText: name });
const selected = (page: Page) => page.getByRole("listbox", { name: "Staff" }).getByRole("option", { selected: true });
const selectionBar = (page: Page) => page.getByTestId("bulk-text-line");
const expectPeople = (page: Page, names: string[]) => expect(people(page)).toContainText(names);

async function chooseFromRowMenu(page: Page, name: string, item: string) {
  await person(page, name).click({ button: "right" });
  await page.getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: item }).click();
}

async function openRename(page: Page, name: string) {
  await person(page, name).getByRole("button", { name: "Edit name" }).click();
  return people(page).getByRole("textbox");
}

async function chooseFromMoreMenu(page: Page, item: string) {
  await page.getByTestId("staff-more").click();
  await page.getByTestId("staff-more-menu").getByText(item, { exact: true }).click();
}

async function checkPeople(page: Page, [first, ...others]: string[]) {
  await chooseFromRowMenu(page, first, "Select");
  for (const name of others) await person(page, name).click();
}

test.describe("a team of four", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster() });
  });

  test("add: the new person joins the list and a message names them", async ({ page }) => {
    await page.getByTestId("staff-add").click();
    await expect(people(page)).toHaveCount(5);
    await expect(person(page, "Member 5")).toBeVisible();
    await expect(page.getByTestId("toast-stack")).toContainText("Member 5 was added to staff list");
  });

  test("rename: Enter keeps the new name", async ({ page }) => {
    const input = await openRename(page, "Liam");
    await input.fill("Noah");
    await input.press("Enter");
    await expectPeople(page, ["Emma", "Noah", "Olivia", HEBREW_NAME]);
  });

  test("rename: Esc keeps the old name", async ({ page }) => {
    const input = await openRename(page, "Liam");
    await input.fill("Noah");
    await input.press("Escape");
    await expect(input).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("rename from the row menu: opens on the current name", async ({ page }) => {
    await chooseFromRowMenu(page, HEBREW_NAME, "Rename");
    await expect(people(page).getByRole("textbox")).toHaveValue(HEBREW_NAME);
  });

  test("rename from the row menu: Enter keeps the new name", async ({ page }) => {
    await chooseFromRowMenu(page, HEBREW_NAME, "Rename");
    const input = people(page).getByRole("textbox");
    await input.fill("Zoe");
    await input.press("Enter");
    await expectPeople(page, ["Emma", "Liam", "Olivia", "Zoe"]);
  });

  test("delete: asks by name, then removes the person", async ({ page }) => {
    await chooseFromRowMenu(page, "Liam", "Delete");
    const dialog = page.getByRole("dialog", { name: "Delete Liam?" });
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toBeHidden();
    await expectPeople(page, ["Emma", "Olivia", HEBREW_NAME]);
  });

  test("delete: cancel keeps the person", async ({ page }) => {
    await chooseFromRowMenu(page, "Liam", "Delete");
    const dialog = page.getByRole("dialog", { name: "Delete Liam?" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("remove all: asks first, then the list is empty and offers to add", async ({ page }) => {
    await chooseFromMoreMenu(page, "Remove all staff");
    const dialog = page.getByRole("dialog", { name: "Remove all staff?" });
    await dialog.getByRole("button", { name: "Remove all" }).click();
    await expect(people(page)).toHaveCount(0);
    await page.getByTestId("staff-empty-add").click();
    await expectPeople(page, ["Member 1"]);
  });

  test("remove all: cancel keeps everyone", async ({ page }) => {
    await chooseFromMoreMenu(page, "Remove all staff");
    const dialog = page.getByRole("dialog", { name: "Remove all staff?" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("search: shows only matching names, whatever the case", async ({ page }) => {
    await page.getByTestId("staff-search-toggle").click();
    await page.getByTestId("staff-search-input").fill("LI");
    await expectPeople(page, ["Liam", "Olivia"]);
    await page.getByTestId("staff-search-input").fill("נועה");
    await expectPeople(page, [HEBREW_NAME]);
  });

  test("search: no match says so, and clearing brings everyone back", async ({ page }) => {
    await page.getByTestId("staff-search-toggle").click();
    await page.getByTestId("staff-search-input").fill("nobody");
    await expect(page.getByTestId("staff-no-match")).toBeVisible();
    await expect(people(page)).toHaveCount(0);
    await page.getByTestId("staff-search-clear").click();
    await expectPeople(page, TEAM);
  });

  test("sort by name, and the choice survives a reload", async ({ page, reloadApp }) => {
    await chooseFromMoreMenu(page, "Name Z–A");
    await expectPeople(page, [...TEAM].reverse());
    await reloadApp();
    await expectPeople(page, [...TEAM].reverse());
  });

  test("select: a click shows the person's availability, a second click closes it", async ({ page }) => {
    await person(page, "Liam").click();
    await expect(selected(page)).toContainText(["Liam"]);
    await expect(page.getByTestId("person-pane-title")).toContainText("Liam");
    await person(page, "Liam").click();
    await expect(selected(page)).toHaveCount(0);
    await expect(page.getByTestId("availability-placeholder")).toBeVisible();
  });

  test("select: Ctrl/Cmd click adds and removes one person", async ({ page }) => {
    await person(page, "Emma").click();
    await person(page, "Olivia").click({ modifiers: ["ControlOrMeta"] });
    await expect(selected(page)).toContainText(["Emma", "Olivia"]);
    await person(page, "Emma").click({ modifiers: ["ControlOrMeta"] });
    await expect(selected(page)).toContainText(["Olivia"]);
  });

  test("select: Shift click takes everyone in between", async ({ page }) => {
    await person(page, "Emma").click();
    await person(page, "Olivia").click({ modifiers: ["Shift"] });
    await expect(selected(page)).toContainText(["Emma", "Liam", "Olivia"]);
  });

  test("selection bar: counts the checked people and deletes them after a confirm", async ({ page }) => {
    await checkPeople(page, ["Emma", "Olivia"]);
    await expect(selectionBar(page)).toContainText("2 selected");
    await selectionBar(page).getByRole("button", { name: "Delete 2" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expectPeople(page, ["Liam", HEBREW_NAME]);
    await expect(selectionBar(page)).toBeHidden();
  });

  test("selection bar: answering No keeps the people and the selection", async ({ page }) => {
    await checkPeople(page, ["Emma", "Olivia"]);
    await selectionBar(page).getByRole("button", { name: "Delete 2" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "No", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expectPeople(page, TEAM);
    await expect(selected(page)).toContainText(["Emma", "Olivia"]);
  });

  test("selection bar: All checks everyone, cancel clears the selection", async ({ page }) => {
    await checkPeople(page, ["Emma"]);
    await selectionBar(page).getByTestId("bulk-select-all").click();
    await expect(selectionBar(page)).toContainText("4 selected");
    await expect(selected(page)).toHaveCount(4);
    await selectionBar(page).getByRole("button", { name: "Cancel selection" }).click();
    await expect(selectionBar(page)).toBeHidden();
    await expect(selected(page)).toHaveCount(0);
  });

  test("added, renamed and deleted people survive a reload", async ({ page, reloadApp }) => {
    await page.getByTestId("staff-add").click();
    await expect(people(page)).toHaveCount(5);
    const input = await openRename(page, "Member 5");
    await input.fill("Ava");
    await input.press("Enter");
    await chooseFromRowMenu(page, "Liam", "Delete");
    await page.getByTestId("staff-delete-confirm").click();
    await expectPeople(page, ["Ava", "Emma", "Olivia", HEBREW_NAME]);
    await reloadApp();
    await expectPeople(page, ["Ava", "Emma", "Olivia", HEBREW_NAME]);
  });
});

test.describe("with assignments", () => {
  test("sort by assignments: the busiest first, then the least busy first", async ({ page, openApp }) => {
    await openApp({
      seed: seedRoster({
        staff: ["Emma", "Liam", "Olivia"],
        posts: ["Kitchen", "Bar"],
        shifts: 4,
        assignments: { Kitchen: ["Olivia", "Liam", "Olivia"] },
      }),
    });
    await expectPeople(page, ["Olivia", "Liam", "Emma"]);
    await chooseFromMoreMenu(page, "Fewest assignments first");
    await expectPeople(page, ["Emma", "Liam", "Olivia"]);
  });

  test("selection bar: deleting people also frees their shifts", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await checkPeople(page, ["Emma"]);
    await selectionBar(page).getByRole("button", { name: "Delete 1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expectPeople(page, ["Liam", "Olivia", HEBREW_NAME]);
    await expect(page.getByRole("button", { name: "Share Schedule" })).toBeDisabled();
  });

  test("delete from the row menu also frees the person's shifts", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await chooseFromRowMenu(page, "Emma", "Delete");
    await page.getByTestId("staff-delete-confirm").click();
    await expectPeople(page, ["Liam", "Olivia", HEBREW_NAME]);
    await expect(page.getByRole("button", { name: "Share Schedule" })).toBeDisabled();
  });
});
