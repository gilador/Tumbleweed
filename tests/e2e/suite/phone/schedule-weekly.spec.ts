import type { Page } from "@playwright/test";
import { expect, setFixedTime, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const WEEK = ["Sun 03/05", "Mon 04/05", "Tue 05/05", "Wed 06/05", "Thu 07/05", "Fri 08/05", "Sat 09/05"];
const WEEK_FROM_TUESDAY = ["Tue 05/05", "Wed 06/05", "Thu 07/05", "Fri 08/05", "Sat 09/05", "Sun 10/05", "Mon 11/05"];
const ALL_DAY = "08:00 → 16:00";

const view = (page: Page, name: "Daily" | "Weekly") => page.getByTestId("roster-period-toggle").getByRole("button", { name });
const days = (page: Page) => page.getByRole("tab");
const day = (page: Page, label: string) => days(page).filter({ hasText: label });
const heading = (page: Page, title: string) => page.getByRole("button", { name: title }).and(page.locator("[aria-expanded]"));
const row = (page: Page, card: string, label: string) =>
  heading(page, card).locator("..").getByRole("button").filter({ hasText: label });
const grid = (page: Page) => page.getByTestId("weekly-roster-grid");
const cell = (page: Page, postIndex: number, shiftIndex: number) => page.getByTestId(`cell-${postIndex}-${shiftIndex}`);
const revealed = (page: Page) => page.getByTestId(/^reveal-name-/);
const sheet = (page: Page) => page.getByTestId("reassign-sheet");
const shiftTimes = (page: Page) => page.getByTestId("shift-times-card");
const mode = (page: Page, name: "24H" | "7D") =>
  shiftTimes(page).getByRole("group", { name: "Schedule Mode" }).getByRole("button", { name });

const toggleShiftTimes = (page: Page) => shiftTimes(page).getByRole("button", { name: "Shift times" }).click();

async function assign(page: Page, card: string, label: string, name: string) {
  await row(page, card, label).click();
  await sheet(page).getByRole("button").filter({ hasText: name }).click();
  await expect(sheet(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await setFixedTime(page, "2026-05-05T09:00:00");
});

test.describe("24H and 7D", () => {
  test("to 7D: a week from today, with the same posts, staff, shifts and availability", async ({ page, openApp, reloadApp }) => {
    await openApp({
      seed: solvableRoster({
        staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Kitchen: [0] } }],
        assignments: { Kitchen: ["Emma"] },
      }),
    });
    await expect(page.getByTestId("roster-period-toggle")).toBeHidden();
    await toggleShiftTimes(page);
    await mode(page, "7D").click();
    await expect(mode(page, "7D")).toHaveAttribute("aria-pressed", "true");
    const expectWeek = async () => {
      for (const [i, label] of WEEK_FROM_TUESDAY.entries())
        await expect(page.getByTestId(`day-header-${i}`)).toContainText(label);
      await expect(page.getByRole("gridcell")).toHaveText(Array.from({ length: 28 }, () => "–"));
      await expect(page.getByTestId("assignments-summary")).toHaveText(/Posts: 2\s*Staff: 4/);
    };
    await expectWeek();
    await reloadApp();
    await expectWeek();
    await view(page, "Daily").click();
    await day(page, "Mon 11/05").click();
    await row(page, "Kitchen", "08:00 → 12:00").click();
    await expect(sheet(page).getByRole("button").filter({ hasText: HEBREW_NAME })).toContainText("Unavailable");
  });

  test("to 24H and back: assignments go, the week's dates and availability return", async ({ page, openApp }) => {
    await openApp({
      seed: solvableWeek({
        staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Bar: [2] } }],
        assignments: { Kitchen: ["Emma"] },
      }),
    });
    await toggleShiftTimes(page);
    await mode(page, "24H").click();
    await expect(page.getByTestId("roster-period-toggle")).toBeHidden();
    await expect(row(page, "Kitchen", ALL_DAY)).toContainText("Unassigned");
    await expect(page.getByTestId("assignments-summary")).toHaveText(/Posts: 2\s*Staff: 4/);
    await mode(page, "7D").click();
    await toggleShiftTimes(page);
    await expect(page.getByTestId("day-header-0")).toContainText("Sun 03/05");
    await page.getByTestId("day-header-2").click();
    await row(page, "Bar", ALL_DAY).click();
    await expect(sheet(page).getByRole("button").filter({ hasText: HEBREW_NAME })).toContainText("Unavailable");
  });

  test("a tap on the mode already chosen changes nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }) });
    await toggleShiftTimes(page);
    await mode(page, "7D").click();
    await expect(page.getByRole("gridcell")).toHaveCount(14);
    await expect(cell(page, 0, 0)).toHaveText("Em");
  });
});

test("start date: every day follows it, assignments stay on their day, and it survives a reload", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", "Liam"] } }) });
  await toggleShiftTimes(page);
  await expect(page.getByLabel("Starting date")).toHaveValue("2026-05-03");
  await page.getByLabel("Starting date").fill("2026-12-28");
  const expectMoved = async () => {
    await expect(page.getByTestId("day-header-0")).toContainText("Mon 28/12");
    await expect(page.getByTestId("day-header-6")).toContainText("Sun 03/01");
    await expect(cell(page, 0, 1)).toHaveText("Li");
  };
  await expectMoved();
  await reloadApp();
  await expectMoved();
});

test.describe("week table", () => {
  const seed = () =>
    solvableWeek({
      assignments: { Kitchen: ["Emma", null, "Liam"], Bar: ["Emma", HEBREW_NAME] },
    });

  test("opens on the whole week with short names and today marked", async ({ page, openApp }) => {
    await openApp({ seed: seed() });
    await expect(view(page, "Weekly")).toHaveAttribute("aria-pressed", "true");
    for (const [i, label] of WEEK.entries()) await expect(page.getByTestId(`day-header-${i}`)).toContainText(label);
    await expect(grid(page).locator('[aria-current="date"]')).toHaveText(/Tue 05\/05.*today/);
    await expect(cell(page, 0, 2)).toHaveText("Li");
    await expect(cell(page, 1, 1)).toHaveText("נל");
    await expect(cell(page, 1, 2)).toHaveText("–");
  });

  test("a tap shows the full name and changes nothing; a second tap hides it", async ({ page, openApp }) => {
    await openApp({ seed: seed() });
    await cell(page, 1, 1).click();
    await expect(revealed(page)).toHaveText(HEBREW_NAME);
    await expect(sheet(page)).toBeHidden();
    await expect(cell(page, 1, 1).getByRole("button")).toHaveCount(0);
    await cell(page, 0, 2).click();
    await expect(revealed(page)).toHaveText("Liam");
    await cell(page, 0, 2).click();
    await expect(revealed(page)).toHaveCount(0);
  });

  test("a tap on an empty cell hides the shown name", async ({ page, openApp }) => {
    await openApp({ seed: seed() });
    await cell(page, 0, 2).click();
    await expect(revealed(page)).toHaveCount(1);
    await cell(page, 1, 4).click();
    await expect(revealed(page)).toHaveCount(0);
  });

  test("a conflict is marked, and the tap explains it", async ({ page, openApp }) => {
    await openApp({ seed: seed() });
    await expect(grid(page).getByTestId("conflict-icon")).toHaveCount(2);
    await cell(page, 1, 0).click();
    await expect(revealed(page)).toContainText("Emma");
    await expect(revealed(page)).toContainText("Also at Kitchen in this shift");
  });

  test("a tap on a day opens that day", async ({ page, openApp }) => {
    await openApp({ seed: seed() });
    await page.getByTestId("day-header-2").click();
    await expect(grid(page)).toBeHidden();
    await expect(view(page, "Daily")).toHaveAttribute("aria-pressed", "true");
    await expect(day(page, "Tue 05/05")).toHaveAttribute("aria-selected", "true");
    await expect(row(page, "Kitchen", ALL_DAY)).toContainText("Liam");
    await expect(row(page, "Bar", ALL_DAY)).toContainText("Unassigned");
  });
});

test.describe("day list", () => {
  test("Daily shows one day at a time, and the choice survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
    await view(page, "Daily").click();
    await expect(days(page)).toContainText(WEEK);
    await expect(row(page, "Kitchen", ALL_DAY)).toContainText("Emma");
    await day(page, "Mon 04/05").click();
    await expect(day(page, "Mon 04/05")).toHaveAttribute("aria-selected", "true");
    await expect(row(page, "Kitchen", ALL_DAY)).toContainText(HEBREW_NAME);
    await reloadApp();
    await expect(view(page, "Daily")).toHaveAttribute("aria-pressed", "true");
    await expect(days(page)).toHaveCount(7);
    await view(page, "Weekly").click();
    await expect(cell(page, 0, 0)).toHaveText("Em");
  });

  test("a change made on one day stays on that day and shows in the week", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek() });
    await view(page, "Daily").click();
    await day(page, "Wed 06/05").click();
    await assign(page, "Bar", ALL_DAY, "Olivia");
    await expect(row(page, "Bar", ALL_DAY)).toContainText("Olivia");
    await view(page, "Weekly").click();
    await expect(cell(page, 1, 3)).toHaveText("Ol");
    await expect(cell(page, 1, 2)).toHaveText("–");
  });

  test("a day is marked once every shift in it is assigned, and loses the mark when one is emptied", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", "Emma"], Bar: ["Liam"] } }) });
    await view(page, "Daily").click();
    await expect(day(page, "Sun 03/05")).toHaveAccessibleName(/assigned$/);
    await day(page, "Mon 04/05").click();
    await expect(day(page, "Mon 04/05")).not.toHaveAccessibleName(/assigned/);
    await assign(page, "Bar", ALL_DAY, "Liam");
    await expect(day(page, "Mon 04/05")).toHaveAccessibleName(/assigned$/);
    await assign(page, "Kitchen", ALL_DAY, "Unassign");
    await expect(day(page, "Mon 04/05")).not.toHaveAccessibleName(/assigned/);
  });

  test("the shift going on now is marked on today's list only", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ posts: ["Kitchen"] }) });
    await page.getByTestId("day-header-2").click();
    await expect(row(page, "Kitchen", ALL_DAY)).toContainText("NOW");
    await day(page, "Mon 04/05").click();
    await expect(row(page, "Kitchen", ALL_DAY)).not.toContainText("NOW");
  });
});
