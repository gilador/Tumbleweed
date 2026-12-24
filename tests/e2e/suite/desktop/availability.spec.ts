import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

type Shown = "all" | "some" | "none";

const pane = (page: Page) => page.getByTestId("availability-heatmap");
const cells = (page: Page) => pane(page).getByTestId("availability-cell");
const cell = (page: Page, where: string) => pane(page).getByRole("button", { name: `${where}:` });
const quickAction = (page: Page, name: string) => page.getByTestId("availability-quick-actions").getByRole("button", { name });
const paneButton = (page: Page, name: string) => pane(page).getByRole("button", { name, exact: true });
const replaceDialog = (page: Page) => page.getByRole("dialog", { name: "Replace the availability?" });

const choose = (page: Page, name: string) => page.getByTestId("staff-member").filter({ hasText: name }).click();
const addToChoice = (page: Page, name: string) =>
  page.getByTestId("staff-member").filter({ hasText: name }).click({ modifiers: ["ControlOrMeta"] });
const openDay = (page: Page, day: string) => pane(page).getByRole("tab", { name: day }).click();

/** Every cell shown, post after post. */
async function expectCells(page: Page, expected: Shown[]) {
  await expect(cells(page)).toHaveCount(expected.length);
  for (const [i, shown] of expected.entries()) await expect(cells(page).nth(i)).toHaveAttribute("data-available", shown);
}

/** The mark under each day of the week: ● all available, ◐ partly, ○ not at all. */
const expectDays = (page: Page, marks: string) =>
  expect(pane(page).getByRole("tab")).toHaveText([...marks].map((mark) => new RegExp(`${mark}$`)));

test.describe("a day", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster() });
  });

  test("nobody is chosen: a hint instead of the map", async ({ page }) => {
    await expect(page.getByTestId("availability-placeholder")).toContainText("Pick a teammate to see and edit their availability");
    await expect(pane(page)).toBeHidden();
  });

  test("open a person: their name, and everything available", async ({ page }) => {
    await choose(page, HEBREW_NAME);
    await expect(page.getByTestId("person-pane-title")).toHaveText(HEBREW_NAME);
    await expectCells(page, ["all", "all", "all", "all"]);
    await expect(page.getByTestId("availability-legend")).toBeHidden();
  });

  test("the close button goes back to the hint", async ({ page }) => {
    await choose(page, "Emma");
    await page.getByTestId("availability-close").click();
    await expect(page.getByTestId("availability-placeholder")).toBeVisible();
  });

  test("a cell turns one shift off and on again", async ({ page }) => {
    await choose(page, "Emma");
    await cell(page, "Kitchen, 12:00").click();
    await expect(cell(page, "Kitchen, 12:00")).toHaveAccessibleName("Kitchen, 12:00: Unavailable");
    await expectCells(page, ["all", "none", "all", "all"]);
    await cell(page, "Kitchen, 12:00").click();
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("an edit is only that person's", async ({ page }) => {
    await choose(page, "Emma");
    await cell(page, "Bar, 08:00").click();
    await expectCells(page, ["all", "all", "none", "all"]);
    await choose(page, "Liam");
    await expect(page.getByTestId("person-pane-title")).toHaveText("Liam");
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("the post's name turns its whole row off, then on", async ({ page }) => {
    await choose(page, "Emma");
    const kitchen = paneButton(page, "Toggle entire post availability Kitchen");
    await kitchen.click();
    await expectCells(page, ["none", "none", "all", "all"]);
    await kitchen.click();
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("the hour turns its whole column off, and completes a partly full one first", async ({ page }) => {
    await choose(page, "Emma");
    const noon = paneButton(page, "Toggle entire hour column availability 12:00");
    await noon.click();
    await expectCells(page, ["all", "none", "all", "none"]);
    await cell(page, "Bar, 12:00").click();
    await noon.click();
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("All Unavailable and All Available run at once when there is no pattern to lose", async ({ page }) => {
    await choose(page, "Emma");
    await quickAction(page, "All Unavailable").click();
    await expectCells(page, ["none", "none", "none", "none"]);
    await quickAction(page, "All Available").click();
    await expectCells(page, ["all", "all", "all", "all"]);
    await expect(replaceDialog(page)).toBeHidden();
  });

  test("a daily roster has no day-of-week actions", async ({ page }) => {
    await choose(page, "Emma");
    await expect(quickAction(page, "All Available")).toBeVisible();
    await expect(quickAction(page, "Weekdays only")).toBeHidden();
    await expect(paneButton(page, "Copy to all days")).toBeHidden();
  });

  test("a custom pattern: Replace overwrites it", async ({ page }) => {
    await choose(page, "Emma");
    await cell(page, "Kitchen, 08:00").click();
    await quickAction(page, "All Unavailable").click();
    await expect(replaceDialog(page)).toContainText('"All Unavailable" overwrites every shift for the selected staff (1)');
    await replaceDialog(page).getByRole("button", { name: "Replace" }).click();
    await expect(replaceDialog(page)).toBeHidden();
    await expectCells(page, ["none", "none", "none", "none"]);
  });

  for (const way of ["Cancel", "Esc"]) {
    test(`a custom pattern: ${way} keeps it`, async ({ page }) => {
      await choose(page, "Emma");
      await cell(page, "Kitchen, 08:00").click();
      await quickAction(page, "All Available").click();
      // the dialog (Radix) hears Esc a few milliseconds after it shows, once it takes the pointer events
      await expect(replaceDialog(page)).toHaveCSS("pointer-events", "auto");
      if (way === "Esc") await page.keyboard.press("Escape");
      else await replaceDialog(page).getByRole("button", { name: "Cancel" }).click();
      await expect(replaceDialog(page)).toBeHidden();
      await expectCells(page, ["none", "all", "all", "all"]);
    });
  }

  test("edits survive a reload", async ({ page, reloadApp }) => {
    await choose(page, HEBREW_NAME);
    await cell(page, "Kitchen, 08:00").click();
    await cell(page, "Bar, 12:00").click();
    await expectCells(page, ["none", "all", "all", "none"]);
    await reloadApp();
    await choose(page, HEBREW_NAME);
    await expectCells(page, ["none", "all", "all", "none"]);
  });
});

test.describe("several people", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma", { name: "Liam", unavailable: { Kitchen: [0] } }, "Olivia", "Noah"] }) });
    await choose(page, "Emma");
    await addToChoice(page, "Liam");
  });

  test("the map counts them, with a legend", async ({ page }) => {
    await expect(page.getByTestId("person-pane-title")).toHaveText("2 selected");
    await expectCells(page, ["some", "all", "all", "all"]);
    await expect(cell(page, "Kitchen, 08:00")).toHaveAccessibleName("Kitchen, 08:00: 1/2");
    await expect(page.getByTestId("availability-legend")).toContainText(/All available.*Some available.*None available/);
  });

  test("a cell some of them can do becomes all, then none", async ({ page }) => {
    await cell(page, "Kitchen, 08:00").click();
    await expectCells(page, ["all", "all", "all", "all"]);
    await cell(page, "Kitchen, 08:00").click();
    await expectCells(page, ["none", "all", "all", "all"]);
  });

  test("a quick action asks for both and changes only them", async ({ page }) => {
    await quickAction(page, "All Unavailable").click();
    await expect(replaceDialog(page)).toContainText("the selected staff (2)");
    await replaceDialog(page).getByRole("button", { name: "Replace" }).click();
    await expectCells(page, ["none", "none", "none", "none"]);
    await addToChoice(page, "Olivia");
    await expectCells(page, ["some", "some", "some", "some"]);
  });
});

test.describe("a post that needs a qualification", () => {
  const posts = [{ name: "Kitchen", required: ["Chef"] }, "Bar"];
  const staff = [{ name: "Emma", qualifications: ["Chef"] }, "Liam", "Olivia", "Noah"];

  test("its row is locked and quick actions leave it alone", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts, qualifications: ["Chef"], staff }) });
    await choose(page, "Liam");
    await expect(page.getByTestId("availability-post-locked")).toHaveText(/Kitchen.*Needs: Chef/);
    await expect(page.getByTestId("availability-cell-locked")).toHaveCount(2);
    await quickAction(page, "All Unavailable").click();
    await expectCells(page, ["none", "none"]);
    await choose(page, "Emma");
    await expect(page.getByTestId("availability-post-locked")).toBeHidden();
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("several people: the row is locked only when none of them is qualified", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts, qualifications: ["Chef"], staff }) });
    await choose(page, "Liam");
    await addToChoice(page, "Olivia");
    await expect(page.getByTestId("availability-post-locked")).toContainText("Kitchen");
    await expectCells(page, ["all", "all"]);
    await addToChoice(page, "Emma");
    await expect(page.getByTestId("availability-post-locked")).toBeHidden();
    await expectCells(page, ["all", "all", "all", "all"]);
  });

  test("every post is locked: the quick actions are off", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts: posts.slice(0, 1), qualifications: ["Chef"], staff: ["Emma", "Liam"] }) });
    await choose(page, "Emma");
    await expect(cells(page)).toHaveCount(0);
    await expect(quickAction(page, "All Available")).toBeDisabled();
    await expect(quickAction(page, "All Unavailable")).toBeDisabled();
  });
});

test.describe("a week from Sunday", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek() });
    await choose(page, "Emma");
  });

  test("a cell changes only the open day", async ({ page }) => {
    await expectDays(page, "●●●●●●●");
    await openDay(page, "Tue");
    await cell(page, "Kitchen, 08:00").click();
    await expectCells(page, ["none", "all"]);
    await expectDays(page, "●●◐●●●●");
    await openDay(page, "Wed");
    await expectCells(page, ["all", "all"]);
  });

  test("Weekdays only and Weekends only", async ({ page }) => {
    await quickAction(page, "Weekdays only").click();
    await expectDays(page, "●●●●●○○");
    await quickAction(page, "Weekends only").click();
    await expect(replaceDialog(page)).toContainText('"Weekends only"');
    await replaceDialog(page).getByRole("button", { name: "Replace" }).click();
    await expectDays(page, "○○○○○●●");
  });

  test("All Day Unavailable and All Day Available change the open day", async ({ page }) => {
    await openDay(page, "Mon");
    await paneButton(page, "All Day Unavailable").click();
    await expectDays(page, "●○●●●●●");
    await paneButton(page, "All Day Available").click();
    await expectDays(page, "●●●●●●●");
  });

  for (const [button, marks] of [
    ["Copy to all days", "◐◐◐◐◐◐◐"],
    ["Copy to weekdays", "◐◐◐◐◐●●"],
    ["Copy to weekend", "◐●●●●◐◐"],
  ]) {
    test(`${button} repeats the open day's pattern`, async ({ page }) => {
      await cell(page, "Kitchen, 08:00").click();
      await paneButton(page, button).click();
      await expectDays(page, marks);
    });
  }

  test("copying also brings availability back", async ({ page }) => {
    await quickAction(page, "Weekdays only").click();
    await paneButton(page, "Copy to weekend").click();
    await expectDays(page, "●●●●●●●");
  });

  test("the week's edits survive a reload", async ({ page, reloadApp }) => {
    await quickAction(page, "Weekends only").click();
    await openDay(page, "Mon");
    await cell(page, "Bar, 08:00").click();
    await expectDays(page, "○◐○○○●●");
    await reloadApp();
    await choose(page, "Emma");
    await expectDays(page, "○◐○○○●●");
  });
});

test.describe("a week from Wednesday", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ startDate: "2026-05-06" }) });
    await choose(page, "Emma");
  });

  test("Copy to weekend goes to Friday and Saturday", async ({ page }) => {
    await cell(page, "Kitchen, 08:00").click();
    await paneButton(page, "Copy to weekend").click();
    await expectDays(page, "◐●◐◐●●●");
  });

  test("Weekdays only leaves out Friday and Saturday", async ({ page }) => {
    await quickAction(page, "Weekdays only").click();
    await expectDays(page, "●●○○●●●");
  });

  test("Weekends only keeps just Friday and Saturday", async ({ page }) => {
    await quickAction(page, "Weekends only").click();
    await expectDays(page, "○○●●○○○");
  });
});
