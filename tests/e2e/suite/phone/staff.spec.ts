import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, LONG_TEAM, seedRoster, solvableRoster } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];

const people = (page: Page) => page.locator("[data-staff-row-id]");
const person = (page: Page, name: string) => people(page).filter({ hasText: name });
const nameInput = (page: Page) => page.getByTestId("edit-staff-name-input");
const selectionBar = (page: Page) => page.getByRole("region", { name: /selected$/ });
const expectPeople = (page: Page, names: string[]) => expect(people(page)).toContainText(names);

const openStaffTab = (page: Page) => page.getByRole("navigation").getByRole("button", { name: "Staff" }).click();
const addPerson = (page: Page) => page.getByRole("button", { name: "Add staff member" }).click();
const openRowActions = (page: Page, name: string) => person(page, name).getByTestId("staff-row-more").click();

async function startDelete(page: Page, name: string) {
  await openRowActions(page, name);
  await page.getByTestId("edit-staff-delete").click();
}

async function sortBy(page: Page, choice: string) {
  await page.getByTestId("staff-sort").click();
  await page.getByTestId("staff-sort-menu").getByRole("menuitemradio", { name: choice }).click();
}

test.describe("a team of four", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openStaffTab(page);
  });

  test("add: the new person joins the list and a message names them", async ({ page }) => {
    await addPerson(page);
    await expect(people(page)).toHaveCount(5);
    await expect(person(page, "Member 5")).toBeVisible();
    await expect(page.getByTestId("toast-stack")).toContainText("Member 5 was added to staff list");
  });

  test("rename: Save keeps the new name", async ({ page }) => {
    await openRowActions(page, "Liam");
    await nameInput(page).fill("Noah");
    await page.getByRole("button", { name: "Save" }).click();
    await expectPeople(page, ["Emma", "Noah", "Olivia", HEBREW_NAME]);
  });

  test("rename: Cancel keeps the old name", async ({ page }) => {
    await openRowActions(page, "Liam");
    await nameInput(page).fill("Noah");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(nameInput(page)).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("a long press on a row opens its rename", async ({ page }) => {
    await person(page, HEBREW_NAME).getByText(HEBREW_NAME).hover();
    await page.mouse.down();
    await expect(nameInput(page)).toHaveValue(HEBREW_NAME);
    await page.mouse.up();
    await expect(nameInput(page)).toBeVisible();
  });

  test("delete: asks first, then removes the person", async ({ page }) => {
    await startDelete(page, "Liam");
    await selectionBar(page).getByRole("button", { name: "Delete 1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expectPeople(page, ["Emma", "Olivia", HEBREW_NAME]);
    await expect(page.getByRole("navigation")).toBeVisible();
  });

  test("delete: answering No keeps the person", async ({ page }) => {
    await startDelete(page, "Liam");
    await selectionBar(page).getByRole("button", { name: "Delete 1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "No", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("select several: tapping rows adds them and they are deleted together", async ({ page }) => {
    await startDelete(page, "Emma");
    await person(page, "Olivia").click();
    await expect(selectionBar(page)).toContainText("2 selected");
    await selectionBar(page).getByRole("button", { name: "Delete 2" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expectPeople(page, ["Liam", HEBREW_NAME]);
  });

  test("select all, then cancel: nobody is removed and the tabs are back", async ({ page }) => {
    await startDelete(page, "Emma");
    await selectionBar(page).getByRole("button", { name: "Select all" }).click();
    await expect(selectionBar(page)).toContainText("4 selected");
    await selectionBar(page).getByRole("button", { name: "Cancel selection" }).click();
    await expect(page.getByRole("navigation")).toBeVisible();
    await expectPeople(page, TEAM);
  });

  test("remove all: asks first, then the list is empty", async ({ page }) => {
    await page.getByTestId("staff-clear").click();
    await page.getByRole("dialog", { name: "Remove all staff?" }).getByRole("button", { name: "Remove all" }).click();
    await expect(people(page)).toHaveCount(0);
    await expect(page.getByText("No staff yet")).toBeVisible();
  });

  test("remove all: cancel keeps everyone", async ({ page }) => {
    await page.getByTestId("staff-clear").click();
    const dialog = page.getByRole("dialog", { name: "Remove all staff?" });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expectPeople(page, TEAM);
  });

  test("search: shows only matching names, whatever the case", async ({ page }) => {
    await page.getByTestId("staff-search-input").fill("LI");
    await expectPeople(page, ["Liam", "Olivia"]);
    await page.getByTestId("staff-search-input").fill("נועה");
    await expectPeople(page, [HEBREW_NAME]);
  });

  test("search: no match says so, and clearing brings everyone back", async ({ page }) => {
    await page.getByTestId("staff-search-input").fill("nobody");
    await expect(page.getByTestId("staff-no-match")).toBeVisible();
    await expect(people(page)).toHaveCount(0);
    await page.getByTestId("staff-search-clear").click();
    await expectPeople(page, TEAM);
  });

  test("sort by name, and the choice survives a reload", async ({ page, reloadApp }) => {
    await sortBy(page, "Name Z–A");
    await expectPeople(page, [...TEAM].reverse());
    await reloadApp();
    await openStaffTab(page);
    await expectPeople(page, [...TEAM].reverse());
  });

  test("added, renamed and deleted people survive a reload", async ({ page, reloadApp }) => {
    await addPerson(page);
    await openRowActions(page, "Member 5");
    await nameInput(page).fill("Ava");
    await nameInput(page).press("Enter");
    await startDelete(page, "Liam");
    await selectionBar(page).getByRole("button", { name: "Delete 1" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Yes, please!" }).click();
    await expectPeople(page, ["Ava", "Emma", "Olivia", HEBREW_NAME]);
    await reloadApp();
    await openStaffTab(page);
    await expectPeople(page, ["Ava", "Emma", "Olivia", HEBREW_NAME]);
  });
});

test("sort by assignments: the busiest first, then the least busy first", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({
      staff: ["Emma", "Liam", "Olivia"],
      posts: ["Kitchen", "Bar"],
      shifts: 4,
      assignments: { Kitchen: ["Olivia", "Liam", "Olivia"] },
    }),
  });
  await openStaffTab(page);
  await expectPeople(page, ["Olivia", "Liam", "Emma"]);
  await sortBy(page, "Fewest assignments first");
  await expectPeople(page, ["Emma", "Liam", "Olivia"]);
});

test.describe("a long team", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: LONG_TEAM }) });
    await openStaffTab(page);
  });

  test("add: the list goes to the new person and marks them for a moment", async ({ page }) => {
    await expect(people(page).last()).not.toBeInViewport();
    await addPerson(page);
    await expect(person(page, "Member 31")).toHaveAttribute("data-just-added", "true");
    await expect(person(page, "Member 31")).toBeInViewport();
    await expect(person(page, "Member 31")).not.toHaveAttribute("data-just-added");
    await expect(person(page, "Member 31")).toBeInViewport({ ratio: 1 });
  });

  test("add during a search: the search is cleared and the new person is in view", async ({ page }) => {
    await page.getByTestId("staff-search-input").fill("Alex 05");
    await expectPeople(page, ["Alex 05"]);
    await addPerson(page);
    await expect(page.getByTestId("staff-search-input")).toHaveValue("");
    await expect(people(page)).toHaveCount(31);
    await expect(person(page, "Member 31")).toBeInViewport({ ratio: 1 });
  });

  test("the last person can be renamed: the floating buttons do not cover them", async ({ page }) => {
    await openRowActions(page, "Alex 30");
    await expect(nameInput(page)).toHaveValue("Alex 30");
  });

  test("back to top: offered only after scrolling, and returns to the first person", async ({ page }) => {
    const toTop = page.getByRole("button", { name: "Scroll staff list to top" });
    await expect(people(page).first()).toBeInViewport();
    await expect(toTop).toBeHidden();
    await people(page).last().scrollIntoViewIfNeeded();
    await expect(people(page).first()).not.toBeInViewport();
    await toTop.click();
    await expect(people(page).first()).toBeInViewport({ ratio: 1 });
    await expect(toTop).toBeHidden();
  });

  test("back from a person's availability: the list is where it was", async ({ page }) => {
    const alex = person(page, "Alex 20");
    await alex.scrollIntoViewIfNeeded();
    const before = (await alex.boundingBox())!.y;
    await alex.click();
    await expect(alex).toBeHidden();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect.poll(async () => (await alex.boundingBox())?.y).toBeCloseTo(before, 0);
  });
});
