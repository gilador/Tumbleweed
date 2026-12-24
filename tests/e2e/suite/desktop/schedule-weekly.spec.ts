import type { Page } from "@playwright/test";
import { expect, setFixedTime, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];
const EMPTY = "click to assign";
const WEEK = ["Sun 03/05", "Mon 04/05", "Tue 05/05", "Wed 06/05", "Thu 07/05", "Fri 08/05", "Sat 09/05"];
const WEEK_FROM_TUESDAY = ["Tue 05/05", "Wed 06/05", "Thu 07/05", "Fri 08/05", "Sat 09/05", "Sun 10/05", "Mon 11/05"];

// the roster tabs are a tablist too: the day tabs are the ones in the day strip
const dayTabs = (page: Page) => page.getByTestId("day-strip-slot").getByRole("tab");
const day = (page: Page, label: string) => dayTabs(page).filter({ hasText: label });
const dayCell = (page: Page, postIndex: number, shiftIndex: number) =>
  page.locator(`[data-pi="${postIndex}"][data-si="${shiftIndex}"]`);
const option = (page: Page, name: string) =>
  page.getByRole("dialog", { name: "Assign worker" }).getByRole("option").filter({ hasText: name });
const grid = (page: Page) => page.getByTestId("weekly-roster-grid");
const weekCell = (page: Page, postIndex: number, shiftIndex: number) => page.getByTestId(`cell-${postIndex}-${shiftIndex}`);
const choice = (page: Page, postIndex: number, shiftIndex: number, name: string) =>
  weekCell(page, postIndex, shiftIndex).getByRole("button").filter({ hasText: name });
const view = (page: Page, name: "Daily" | "Weekly") => page.getByRole("button", { name, exact: true });
const startDate = (page: Page) => page.getByLabel("Starting date");

const openShiftTimes = (page: Page) => page.getByTestId("shift-settings-button").click();
const closeShiftTimes = async (page: Page) => {
  await page.getByRole("button", { name: "Close shift configuration" }).click();
  await expect(page.getByRole("heading", { name: "Shift Configuration" })).toBeHidden();
};

async function switchMode(page: Page, mode: "24H" | "7D") {
  await openShiftTimes(page);
  await page.getByRole("button", { name: mode, exact: true }).click();
  await closeShiftTimes(page);
}

test.beforeEach(async ({ page }) => {
  await setFixedTime(page, "2026-05-05T09:00:00");
});

test.describe("24H and 7D", () => {
  test("to 7D: a week from today, with the same people, positions, shifts and availability", async ({ page, openApp, reloadApp }) => {
    await openApp({
      seed: solvableRoster({
        staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Kitchen: [0] } }],
        assignments: { Kitchen: ["Emma"] },
      }),
    });
    await expect(dayTabs(page)).toHaveCount(0);
    await switchMode(page, "7D");
    const expectWeek = async () => {
      await expect(dayTabs(page)).toContainText(WEEK_FROM_TUESDAY);
      await expect(page.locator('[data-card-id^="post-"]')).toContainText(["Kitchen", "Bar"]);
      await expect(page.locator('[data-card-id="post-post-1"]')).toContainText("08:00 → 12:00");
      await expect(page.locator('[data-card-id="post-post-1"]')).toContainText("12:00 → 16:00");
      await expect(page.getByTestId("staff-member")).toContainText(TEAM);
      await expect(dayCell(page, 0, 0)).toContainText(EMPTY);
    };
    await expectWeek();
    await reloadApp();
    await expectWeek();
    await day(page, "Mon 11/05").click();
    await dayCell(page, 0, 12).click();
    await expect(option(page, HEBREW_NAME).getByTestId("candidate-note")).toHaveText("Unavailable");
  });

  test("to 24H: one day with the same people, positions and shifts, and no assignments", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ shifts: 2, assignments: { Kitchen: ["Emma"] } }) });
    await switchMode(page, "24H");
    await expect(dayTabs(page)).toHaveCount(0);
    await expect(view(page, "Weekly")).toBeHidden();
    await expect(page.locator('[data-card-id^="post-"]')).toContainText(["Kitchen", "Bar"]);
    await expect(page.getByTestId("staff-member")).toContainText(TEAM);
    await expect(page.locator("[data-pi]")).toContainText([EMPTY, EMPTY, EMPTY, EMPTY]);
  });

  test("back to 7D: the week's dates and each day's availability return", async ({ page, openApp }) => {
    await openApp({
      seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Bar: [2] } }] }),
    });
    await switchMode(page, "24H");
    await switchMode(page, "7D");
    await expect(dayTabs(page)).toContainText(WEEK);
    const noteOn = async (label: string, shiftIndex: number) => {
      await day(page, label).click();
      await dayCell(page, 1, shiftIndex).click();
      return option(page, HEBREW_NAME).getByTestId("candidate-note");
    };
    await expect(await noteOn("Tue 05/05", 2)).toHaveText("Unavailable");
    await page.keyboard.press("Escape");
    await expect(await noteOn("Wed 06/05", 3)).toHaveCount(0);
  });

  test("a press on the mode already chosen, 24H, changes nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await switchMode(page, "24H");
    await expect(page.locator("[data-pi]")).toHaveCount(4);
    await expect(dayCell(page, 0, 0)).toContainText("Emma");
  });

  test("a press on the mode already chosen, 7D, changes nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }) });
    await switchMode(page, "7D");
    await expect(dayTabs(page)).toContainText(WEEK);
    await expect(page.locator("[data-pi]")).toHaveCount(2);
    await expect(dayCell(page, 0, 0)).toContainText("Emma");
  });
});

test("start date: every day follows it, assignments stay on their day, and it survives a reload", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", "Liam"] } }) });
  await openShiftTimes(page);
  await expect(startDate(page)).toHaveValue("2026-05-03");
  await startDate(page).fill("2026-12-28");
  await closeShiftTimes(page);
  const expectMoved = async () => {
    await expect(dayTabs(page)).toContainText([
      "Mon 28/12", "Tue 29/12", "Wed 30/12", "Thu 31/12", "Fri 01/01", "Sat 02/01", "Sun 03/01",
    ]);
    await expect(dayCell(page, 0, 0)).toContainText("Emma");
    await day(page, "Tue 29/12").click();
    await expect(dayCell(page, 0, 1)).toContainText("Liam");
  };
  await expectMoved();
  await reloadApp();
  await expectMoved();
});

test.describe("day tabs", () => {
  test("open on the first day, and each tab shows its own day", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", null, HEBREW_NAME] } }) });
    await expect(day(page, "Sun 03/05")).toHaveAttribute("aria-selected", "true");
    await expect(dayCell(page, 0, 0)).toContainText("Emma");
    await day(page, "Tue 05/05").click();
    await expect(day(page, "Tue 05/05")).toHaveAttribute("aria-selected", "true");
    await expect(day(page, "Sun 03/05")).toHaveAttribute("aria-selected", "false");
    await expect(dayCell(page, 0, 0)).toHaveCount(0);
    await expect(dayCell(page, 0, 2)).toContainText(HEBREW_NAME);
  });

  test("an assignment made on one day stays on that day", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek() });
    await day(page, "Mon 04/05").click();
    await dayCell(page, 1, 1).click();
    await option(page, "Olivia").click();
    await expect(dayCell(page, 1, 1)).toContainText("Olivia");
    await day(page, "Sun 03/05").click();
    await expect(dayCell(page, 1, 0)).toContainText(EMPTY);
  });

  test("a day is marked once every shift in it is assigned", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", "Emma"], Bar: ["Liam"] } }) });
    await expect(day(page, "Sun 03/05")).toHaveAccessibleName(/assigned$/);
    await expect(day(page, "Mon 04/05")).not.toHaveAccessibleName(/assigned/);
    await day(page, "Mon 04/05").click();
    await dayCell(page, 1, 1).click();
    await option(page, "Liam").click();
    await expect(day(page, "Mon 04/05")).toHaveAccessibleName(/assigned$/);
    await reloadApp();
    await expect(day(page, "Mon 04/05")).toHaveAccessibleName(/assigned$/);
  });

  test("a day loses its mark when one of its shifts is emptied in the week view", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"], Bar: ["Liam"] } }) });
    await expect(day(page, "Sun 03/05")).toHaveAccessibleName(/assigned$/);
    await view(page, "Weekly").click();
    await weekCell(page, 0, 0).click();
    await choice(page, 0, 0, "–").click();
    await view(page, "Daily").click();
    await expect(day(page, "Sun 03/05")).not.toHaveAccessibleName(/assigned/);
  });

  test("a shift emptied in the day view is empty in the week view, and its day loses the mark", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"], Bar: ["Liam"] } }) });
    await dayCell(page, 0, 0).click();
    await option(page, "Unassign").click();
    await expect(dayCell(page, 0, 0)).toContainText(EMPTY);
    await expect(day(page, "Sun 03/05")).not.toHaveAccessibleName(/assigned/);
    await view(page, "Weekly").click();
    await expect(weekCell(page, 0, 0)).toHaveText("–");
  });
});

test.describe("week view", () => {
  test("shows the whole week at once with today marked, and Daily goes back", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", null, null, null, null, null, "Liam"], Bar: [null, HEBREW_NAME] } }) });
    await view(page, "Weekly").click();
    for (const [i, label] of WEEK.entries()) await expect(page.getByTestId(`day-header-${i}`)).toContainText(label);
    await expect(grid(page).locator('[aria-current="date"]')).toHaveText(/Tue 05\/05.*today/);
    await expect(grid(page)).toContainText("Kitchen");
    await expect(weekCell(page, 0, 0)).toHaveText("Emma");
    await expect(weekCell(page, 0, 6)).toHaveText("Liam");
    await expect(weekCell(page, 1, 1)).toHaveText(HEBREW_NAME);
    await expect(weekCell(page, 1, 0)).toHaveText("–");
    await expect(dayTabs(page)).toHaveCount(0);
    await view(page, "Daily").click();
    await expect(grid(page)).toBeHidden();
    await expect(dayTabs(page)).toHaveCount(7);
  });

  test("a cell's list assigns a person, and it survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableWeek() });
    await view(page, "Weekly").click();
    await weekCell(page, 1, 2).click();
    await expect(weekCell(page, 1, 2).getByRole("button")).toContainText(["–", ...TEAM]);
    await choice(page, 1, 2, HEBREW_NAME).click();
    await expect(weekCell(page, 1, 2).getByRole("button")).toHaveCount(0);
    await expect(weekCell(page, 1, 2)).toHaveText(HEBREW_NAME);
    await reloadApp();
    await day(page, "Tue 05/05").click();
    await expect(dayCell(page, 1, 2)).toContainText(HEBREW_NAME);
  });

  test("a filled cell can be given to someone else or cleared", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma", "Emma"] } }) });
    await view(page, "Weekly").click();
    await weekCell(page, 0, 0).click();
    await choice(page, 0, 0, "Liam").click();
    await expect(weekCell(page, 0, 0)).toHaveText("Liam");
    await weekCell(page, 0, 1).click();
    await choice(page, 0, 1, "–").click();
    await expect(weekCell(page, 0, 1)).toHaveText("–");
    await expect(weekCell(page, 0, 0)).toHaveText("Liam");
  });

  test("a second click closes the list, and a click on another cell moves it there", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }) });
    await view(page, "Weekly").click();
    await weekCell(page, 0, 0).click();
    await expect(weekCell(page, 0, 0).getByRole("button")).toHaveCount(5);
    await weekCell(page, 0, 2).click();
    await expect(weekCell(page, 0, 0).getByRole("button")).toHaveCount(0);
    await expect(weekCell(page, 0, 2).getByRole("button")).toHaveCount(5);
    await weekCell(page, 0, 2).click({ position: { x: 4, y: 4 } });
    await expect(weekCell(page, 0, 2).getByRole("button")).toHaveCount(0);
    await expect(weekCell(page, 0, 0)).toHaveText("Emma");
  });

  test("conflicts are marked in the cells and noted in the list", async ({ page, openApp }) => {
    await openApp({
      seed: solvableWeek({
        qualifications: ["Chef"],
        staff: ["Emma", { name: "Liam", qualifications: ["Chef"] }, { name: "Olivia", qualifications: ["Chef"], unavailable: { Kitchen: [0, 1] } }, { name: HEBREW_NAME, qualifications: ["Chef"] }],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        assignments: { Kitchen: [null, "Olivia", "Emma", "Liam"], Bar: ["Liam", null, null, "Liam"] },
      }),
    });
    await view(page, "Weekly").click();
    await expect(weekCell(page, 0, 1)).toHaveAccessibleName("Olivia. Marked unavailable for this shift");
    await expect(weekCell(page, 0, 2)).toHaveAccessibleName("Emma. Missing qualification: Chef");
    await expect(weekCell(page, 0, 3)).toHaveAccessibleName("Liam. Also at Bar in this shift");
    await expect(weekCell(page, 1, 3)).toHaveAccessibleName("Liam. Also at Kitchen in this shift");
    await expect(grid(page).getByTestId("conflict-icon")).toHaveCount(4);
    await weekCell(page, 0, 0).click();
    await expect(weekCell(page, 0, 0).getByRole("button")).toContainText([
      "–", HEBREW_NAME, /Liam.*Already at Bar/, /Olivia.*Unavailable/, /Emma.*Not qualified: Chef/,
    ]);
  });

  test("a position added from the week view gets an empty row", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }) });
    await view(page, "Weekly").click();
    await page.getByTestId("weekly-corner").getByTestId("add-position-button").click();
    await expect(grid(page)).toContainText("Post 3");
    await expect(weekCell(page, 0, 0)).toHaveText("–");
    await expect(weekCell(page, 1, 0)).toHaveText("Emma");
  });

  test("days that do not fit are reached with the arrows", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ shifts: 4 }) });
    await view(page, "Weekly").click();
    const saturday = page.getByTestId("day-header-6");
    await expect(saturday).not.toBeInViewport();
    await expect(page.getByTestId("weekly-scroll-start")).toBeHidden();
    await expect(async () => {
      if (await page.getByTestId("weekly-scroll-end").isVisible())
        await page.getByTestId("weekly-scroll-end").click({ timeout: 1000 });
      await expect(saturday).toBeInViewport({ timeout: 500 });
    }).toPass();
    await expect(page.getByTestId("weekly-scroll-start")).toBeVisible();
  });
});
