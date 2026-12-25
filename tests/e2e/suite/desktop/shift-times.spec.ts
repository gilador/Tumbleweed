import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const heading = (page: Page) => page.getByRole("heading", { name: "Shift Configuration" });
const openPanel = async (page: Page) => {
  await page.getByTestId("shift-settings-button").click();
  await expect(heading(page)).toBeVisible();
};
const closePanel = async (page: Page) => {
  await page.getByRole("button", { name: "Close shift configuration" }).click();
  await expect(heading(page)).toBeHidden();
};

const chips = (page: Page) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button");
/** "2×4.0h": two shifts of four hours. */
const chip = (page: Page, option: string) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button", { name: option });
const selectedChip = (page: Page) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button", { pressed: true });
const confirmDialog = (page: Page) => page.getByRole("dialog", { name: "Change shift count" });
const toasts = (page: Page) => page.getByTestId("toast-stack");

const ranges = (page: Page) => page.getByTestId("activity-range-select");
const rangeForm = (page: Page) => page.getByTestId("new-range-form");
const rangeName = (page: Page) => rangeForm(page).getByRole("textbox", { name: "Range name" });
const chosenRange = (page: Page) => ranges(page).locator("option:checked");
const timeButton = (page: Page, which: "Start" | "End") => page.getByRole("button", { name: new RegExp(`^${which} \\d\\d:\\d\\d$`) });

const schedule = (page: Page) => page.getByTestId("schedule-section-content");
const postRows = (page: Page, post: number): Locator => schedule(page).locator(`[data-shift-index][data-post-id="post-${post}"]`);
/** The shifts of the first post, as its card shows them. */
const expectShifts = (page: Page, times: string[]) => expect(postRows(page, 1)).toContainText(times);

const choose = (page: Page, name: string) => page.getByTestId("staff-member").filter({ hasText: name }).click();
/** The shifts the open person cannot do, post after post: "Kitchen, 22:00". */
async function expectUnavailable(page: Page, shown: number, unavailable: string[]) {
  const cells = page.getByTestId("availability-heatmap").getByTestId("availability-cell");
  await expect(cells).toHaveCount(shown);
  const blocked = page.getByTestId("availability-heatmap").getByRole("button", { name: /: Unavailable$/ });
  await expect(blocked).toHaveCount(unavailable.length);
  for (const [i, where] of unavailable.entries()) await expect(blocked.nth(i)).toHaveAccessibleName(`${where}: Unavailable`);
}

async function pickTime(page: Page, which: "Start" | "End", time: string) {
  const [hour, minute] = time.split(":");
  await timeButton(page, which).click();
  await page.getByTestId("time-input-hours").getByRole("button", { name: hour, exact: true }).click();
  await page.getByTestId("time-input-minutes").getByRole("button", { name: minute, exact: true }).click();
  await heading(page).click();
  await expect(page.getByTestId("time-input-hours")).toBeHidden();
  await expect(timeButton(page, which)).toHaveAccessibleName(`${which} ${time}`);
}

/** The dialog (Radix) hears Esc a few milliseconds after it shows, once it takes the pointer events. */
async function pressEscInDialog(page: Page) {
  await expect(confirmDialog(page)).toHaveCSS("pointer-events", "auto");
  await page.keyboard.press("Escape");
}

async function saveRange(page: Page, name: string) {
  await ranges(page).selectOption({ label: "+ New range…" });
  await rangeName(page).fill(name);
  await rangeForm(page).getByRole("button", { name: "Save" }).click();
}

test.describe("the panel", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster() });
  });

  test("opens from Shift times and closes with its button", async ({ page }) => {
    await expect(heading(page)).toBeHidden();
    await openPanel(page);
    await closePanel(page);
  });

  test("Esc closes it", async ({ page }) => {
    await openPanel(page);
    await page.keyboard.press("Escape");
    await expect(heading(page)).toBeHidden();
  });

  test("Esc with a time picker open closes only the picker", async ({ page }) => {
    await openPanel(page);
    await timeButton(page, "Start").click();
    await expect(page.getByTestId("time-input-hours")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("time-input-hours")).toBeHidden();
    await expect(heading(page)).toBeVisible();
  });

  test("a click beside it closes it", async ({ page }) => {
    await openPanel(page);
    await page.mouse.click(5, 400);
    await expect(heading(page)).toBeHidden();
  });
});

test.describe("operating hours", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
  });

  test("a later start moves and shortens the shifts", async ({ page }) => {
    await pickTime(page, "Start", "10:00");
    await expectShifts(page, ["10:00 → 13:00", "13:00 → 16:00"]);
  });

  test("a later end makes the shifts longer", async ({ page }) => {
    await pickTime(page, "End", "20:00");
    await expectShifts(page, ["08:00 → 14:00", "14:00 → 20:00"]);
  });

  test("an end before the start runs past midnight", async ({ page }) => {
    await pickTime(page, "Start", "22:00");
    await pickTime(page, "End", "06:00");
    await expectShifts(page, ["22:00 → 02:00", "02:00 → 06:00"]);
  });

  test("a quarter of an hour is possible", async ({ page }) => {
    await pickTime(page, "Start", "08:30");
    await expectShifts(page, ["08:30 → 12:15", "12:15 → 16:00"]);
  });

  test("the day's length and the options count the minutes", async ({ page }) => {
    await pickTime(page, "Start", "08:30");
    await expect(page.getByText("7.5hr", { exact: true })).toBeVisible();
    await expect(selectedChip(page)).toHaveAccessibleName("2×3.8h");
  });

  test("the new hours survive a reload", async ({ page, reloadApp }) => {
    await pickTime(page, "End", "18:00");
    await expectShifts(page, ["08:00 → 13:00", "13:00 → 18:00"]);
    await reloadApp();
    await expectShifts(page, ["08:00 → 13:00", "13:00 → 18:00"]);
    await openPanel(page);
    await expect(timeButton(page, "End")).toHaveAccessibleName("End 18:00");
  });

  test("a click outside the time picker closes only the picker", async ({ page }) => {
    await timeButton(page, "Start").click();
    await expect(page.getByTestId("time-input-hours")).toBeVisible();
    await heading(page).click();
    await expect(page.getByTestId("time-input-hours")).toBeHidden();
    await expect(heading(page)).toBeVisible();
  });
});

test("new hours with the same number of shifts keep the assignments", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
  await openPanel(page);
  await pickTime(page, "End", "20:00");
  await expect(postRows(page, 1)).toContainText([/08:00 → 14:00.*Emma/, new RegExp(`14:00 → 20:00.*${HEBREW_NAME}`)]);
});

test.describe("new hours that cannot keep the number of shifts", () => {
  const addQuarter = async (page: Page) => {
    await timeButton(page, "End").click();
    await page.getByTestId("time-input-minutes").getByRole("button", { name: "15", exact: true }).click();
  };

  test("without assignments the day is re-cut at once", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
    await pickTime(page, "End", "16:15");
    await expectShifts(page, ["08:00 → 10:45", "10:45 → 13:30", "13:30 → 16:15"]);
    await expect(confirmDialog(page)).toBeHidden();
  });

  test.describe("with assignments", () => {
    test.beforeEach(async ({ page, openApp }) => {
      await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
      await openPanel(page);
      await addQuarter(page);
      await expect(confirmDialog(page)).toContainText("This will change to 3 shifts and clear the existing assignments");
      await expect(page.getByTestId("time-input-hours")).toBeHidden();
    });

    test("Keep current leaves the hours, the shifts and the people", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Keep current" }).click();
      await expect(confirmDialog(page)).toBeHidden();
      await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:00");
      await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
      await expect(postRows(page, 1)).toContainText([/08:00 → 12:00.*Emma/, new RegExp(`12:00 → 16:00.*${HEBREW_NAME}`)]);
    });

    test("Change shifts clears them; Undo brings the people and the hours back", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Change shifts" }).click();
      await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:15");
      await expectShifts(page, ["08:00 → 10:45", "10:45 → 13:30", "13:30 → 16:15"]);
      await expect(page.getByTestId("who-chip")).toHaveCount(0);
      await expect(selectedChip(page)).toHaveAccessibleName("3×2.8h");
      await toasts(page).getByRole("button", { name: "Undo" }).click();
      await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:00");
      await expect(postRows(page, 1)).toContainText([/08:00 → 12:00.*Emma/, new RegExp(`12:00 → 16:00.*${HEBREW_NAME}`)]);
    });
  });
});

test("a weekly roster: new hours change every day", async ({ page, openApp }) => {
  await openApp({ seed: solvableWeek() });
  await openPanel(page);
  await pickTime(page, "End", "20:00");
  await closePanel(page);
  for (const day of ["Sunday", "Saturday"]) {
    await schedule(page).getByRole("tab", { name: day }).click();
    await expectShifts(page, ["08:00 → 20:00"]);
  }
});

test.describe("saved ranges", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
  });

  test("a built-in range sets both times", async ({ page }) => {
    await expect(chosenRange(page)).toHaveText("Not saved");
    await ranges(page).selectOption({ label: "Morning" });
    await expect(timeButton(page, "Start")).toHaveAccessibleName("Start 06:00");
    await expect(timeButton(page, "End")).toHaveAccessibleName("End 14:00");
    await expectShifts(page, ["06:00 → 10:00", "10:00 → 14:00"]);
  });

  test("the menu names hours picked by hand when they match a range", async ({ page }) => {
    await pickTime(page, "Start", "09:00");
    await expect(chosenRange(page)).toHaveText("Not saved");
    await pickTime(page, "End", "17:00");
    await expect(chosenRange(page)).toHaveText("9-to-5");
    await expect(page.getByTestId("delete-range")).toBeHidden();
  });

  test("a new range is saved, chosen again later, and survives a reload", async ({ page, reloadApp }) => {
    await saveRange(page, "משמרת בוקר");
    await expect(rangeForm(page)).toBeHidden();
    await expect(chosenRange(page)).toHaveText("משמרת בוקר");
    await ranges(page).selectOption({ label: "Noon" });
    await expectShifts(page, ["12:00 → 16:00", "16:00 → 20:00"]);
    await reloadApp();
    await openPanel(page);
    await ranges(page).selectOption({ label: "משמרת בוקר" });
    await expectShifts(page, ["08:00 → 12:00", "12:00 → 16:00"]);
  });

  test("delete removes the range and keeps the hours; Undo brings it back", async ({ page }) => {
    await saveRange(page, "Opening");
    await page.getByRole("button", { name: "Delete range Opening" }).click();
    await expect(chosenRange(page)).toHaveText("Not saved");
    await expect(ranges(page).getByRole("option", { name: "Opening" })).toHaveCount(0);
    await expectShifts(page, ["08:00 → 12:00", "12:00 → 16:00"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(chosenRange(page)).toHaveText("Opening");
  });

  for (const [problem, name, message] of [
    ["no name", "   ", "A name is required"],
    ["a name that is taken", "morning", "This name is already taken"],
    ["a name that is too long", "x".repeat(25), "Up to 24 characters"],
  ]) {
    test(`${problem}: says so and saves nothing`, async ({ page }) => {
      await saveRange(page, name);
      await expect(page.getByTestId("new-range-error")).toHaveText(message);
      await expect(rangeForm(page)).toBeVisible();
      await rangeName(page).fill("Opening");
      await expect(page.getByTestId("new-range-error")).toBeHidden();
      await rangeForm(page).getByRole("button", { name: "Cancel" }).click();
      await expect(chosenRange(page)).toHaveText("Not saved");
    });
  }

  test("hours that already have a name are not saved twice", async ({ page }) => {
    await ranges(page).selectOption({ label: "Morning" });
    await saveRange(page, "Opening");
    await expect(page.getByTestId("new-range-error")).toHaveText(/These hours already have a name: .?Morning/);
  });

  test("Esc in the new-range form closes the form, not the panel", async ({ page }) => {
    await ranges(page).selectOption({ label: "+ New range…" });
    await rangeName(page).press("Escape");
    await expect(rangeForm(page)).toBeHidden();
    await expect(heading(page)).toBeVisible();
    await expect(chosenRange(page)).toHaveText("Not saved");
  });
});

test("a full list of saved ranges takes no more", async ({ page, openApp }) => {
  const savedRanges = Array.from({ length: 100 }, (_, i) => ({
    id: `range-${i}`,
    name: `Range ${i}`,
    start: `${String(i % 24).padStart(2, "0")}:15`,
    end: `${String(Math.floor(i / 24)).padStart(2, "0")}:45`,
  }));
  await openApp({ seed: { ...solvableRoster(), savedRanges } });
  await openPanel(page);
  await expect(ranges(page).getByRole("option", { name: "Maximum of 100 ranges" })).toBeDisabled();
});

test.describe("intensity", () => {
  test("each option is a whole division of the day, and the current one is marked", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
    await expect(chips(page)).toHaveText(["18 h", "24 h", "42 h", "81 h", "160.5 h"]);
    await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
    await expect(page.getByText("Posts: 2 × shifts: 2 = 4 assignments needed")).toBeVisible();
  });

  test("another option re-cuts the day, and it survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
    await chip(page, "4×2.0h").click();
    await expect(toasts(page)).toContainText("Changed to 4 shifts");
    await expect(selectedChip(page)).toHaveAccessibleName("4×2.0h");
    const fourShifts = ["08:00 → 10:00", "10:00 → 12:00", "12:00 → 14:00", "14:00 → 16:00"];
    await expectShifts(page, fourShifts);
    await reloadApp();
    await expectShifts(page, fourShifts);
  });

  test("unavailability stays on the same hours when the number of shifts changes", async ({ page, openApp, reloadApp }) => {
    const staff = [{ name: "Emma", unavailable: { Kitchen: [2], Bar: [2] } }, "Liam", "Olivia", HEBREW_NAME];
    await openApp({ seed: solvableRoster({ staff, shifts: 3, startTime: "06:00", endTime: "06:00" }) });
    await choose(page, "Emma");
    await expectUnavailable(page, 6, ["Kitchen, 22:00", "Bar, 22:00"]);
    await openPanel(page);
    await chip(page, "6×4.0h").click();
    await expect(selectedChip(page)).toHaveAccessibleName("6×4.0h");
    await closePanel(page);
    const night = ["Kitchen, 22:00", "Kitchen, 02:00", "Bar, 22:00", "Bar, 02:00"];
    await expectUnavailable(page, 12, night);
    await reloadApp();
    await choose(page, "Emma");
    await expectUnavailable(page, 12, night);
    await choose(page, "Liam");
    await expectUnavailable(page, 12, []);
  });

  test("Undo brings the former shifts back", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openPanel(page);
    await chip(page, "1×8.0h").click();
    await expectShifts(page, ["08:00 → 16:00"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expectShifts(page, ["08:00 → 12:00", "12:00 → 16:00"]);
    await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
  });

  test("the current option does nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await openPanel(page);
    await chip(page, "2×4.0h").click();
    await expect(confirmDialog(page)).toBeHidden();
    await expect(postRows(page, 1).first()).toContainText("Emma");
  });

  test("a weekly roster: an option changes every day", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek() });
    await openPanel(page);
    await chip(page, "2×4.0h").click();
    await closePanel(page);
    for (const day of ["Sunday", "Saturday"]) {
      await schedule(page).getByRole("tab", { name: day }).click();
      await expectShifts(page, ["08:00 → 12:00", "12:00 → 16:00"]);
    }
  });

  test.describe("with assignments", () => {
    test.beforeEach(async ({ page, openApp }) => {
      await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
      await openPanel(page);
      await chip(page, "4×2.0h").click();
      await expect(confirmDialog(page)).toContainText("This will change to 4 shifts and clear the existing assignments");
    });

    test("Change shifts clears them", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Change shifts" }).click();
      await expect(postRows(page, 1)).toHaveCount(4);
      await expect(page.getByTestId("who-chip")).toHaveCount(0);
    });

    test("Undo after the change brings them back", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Change shifts" }).click();
      await expect(postRows(page, 1)).toHaveCount(4);
      await toasts(page).getByRole("button", { name: "Undo" }).click();
      await expect(postRows(page, 1)).toContainText(["Emma", HEBREW_NAME]);
    });

    test("Keep current changes nothing", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Keep current" }).click();
      await expect(confirmDialog(page)).toBeHidden();
      await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
      await expect(postRows(page, 1)).toContainText(["Emma", HEBREW_NAME]);
    });

    test("Esc answers Keep current", async ({ page }) => {
      await pressEscInDialog(page);
      await expect(confirmDialog(page)).toBeHidden();
      await expect(postRows(page, 1)).toContainText(["Emma", HEBREW_NAME]);
    });

    test("Esc in the question leaves the panel open", async ({ page }) => {
      await pressEscInDialog(page);
      await expect(confirmDialog(page)).toBeHidden();
      await expect(heading(page)).toBeVisible();
    });
  });
});

test.describe("not enough people", () => {
  test("options that need more staff are blocked and explain why", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma", "Liam", "Olivia"], shifts: 1 }) });
    await openPanel(page);
    await expect(page.getByText("Greyed-out options need more staff")).toBeVisible();
    const blocked = chip(page, "2×4.0h — Need 1 more staff");
    await expect(blocked).toHaveAttribute("aria-disabled", "true");
    await blocked.click({ force: true });
    await expect(page.getByRole("status").filter({ hasText: "Need 1 more staff or 1 fewer posts" })).toBeVisible();
    await expectShifts(page, ["08:00 → 16:00"]);
  });

  test("the roster's own shifts are short of staff: the note says how many", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia"] }) });
    await openPanel(page);
    await expect(page.getByTestId("intensity-staff-gap")).toHaveText("Need 1 more staff");
    await expect(selectedChip(page)).toHaveAccessibleName("1×8.0h — Need 1 more staff");
  });

  test("the roster's own shifts are short of a qualification: the note names it", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        staff: [{ name: "Emma", qualifications: ["Chef"] }, "Liam", "Olivia", HEBREW_NAME],
      }),
    });
    await openPanel(page);
    await expect(page.getByTestId("intensity-qualification-gap")).toHaveText(/Missing people qualified as ".?Chef.?": 1$/);
    await expect(selectedChip(page)).toHaveAttribute("aria-disabled", "true");
    await chip(page, "1×8.0h").click();
    await expect(page.getByTestId("intensity-qualification-gap")).toBeHidden();
    await expectShifts(page, ["08:00 → 16:00"]);
  });

  test("too few people left for the shifts: the day is re-cut and unavailability stays on its hours", async ({ page, openApp }) => {
    const staff = [{ name: "Emma", unavailable: { Kitchen: [2] } }, "Liam"];
    await openApp({ seed: solvableRoster({ posts: ["Kitchen"], staff, shifts: 3, startTime: "06:00", endTime: "06:00" }) });
    await choose(page, "Emma");
    await expectUnavailable(page, 3, ["Kitchen, 22:00"]);
    await page.getByTestId("staff-member").filter({ hasText: "Liam" }).click({ button: "right" });
    await page.getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("dialog", { name: "Delete Liam?" }).getByRole("button", { name: "Delete" }).click();
    await expectShifts(page, ["06:00 → 06:00"]);
    await expectUnavailable(page, 1, ["Kitchen, 06:00"]);
  });

  test("nobody at all: a sentence instead of the options", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: [] }) });
    await openPanel(page);
    await expect(page.getByText("Not enough staff to cover all posts — add more staff or reduce posts")).toBeVisible();
    await expect(chips(page)).toHaveCount(0);
  });
});
