import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const card = (page: Page) => page.getByTestId("shift-times-card");
const summary = (page: Page) => page.getByTestId("shift-times-summary");
const toggleCard = (page: Page) => card(page).getByRole("button", { name: /^Shift times/ }).click();

const chips = (page: Page) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button");
/** "2×4.0h": two shifts of four hours. */
const chip = (page: Page, option: string) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button", { name: option });
const selectedChip = (page: Page) => page.getByRole("group", { name: "Shift Intensity" }).getByRole("button", { pressed: true });
const confirmDialog = (page: Page) => page.getByRole("dialog", { name: "Change shift count" });
const toasts = (page: Page) => page.getByTestId("toast-stack");
const timeButton = (page: Page, which: "Start" | "End") => page.getByRole("button", { name: new RegExp(`^${which} \\d\\d:\\d\\d$`) });

/** The roster's shift rows, post after post: "08:00 → 12:00 Emma". */
const rows = (page: Page) => page.getByRole("button", { name: /^\d\d:\d\d → \d\d:\d\d/ });
const expectRows = async (page: Page, texts: string[]) => {
  await expect(rows(page)).toHaveCount(texts.length);
  await expect(rows(page)).toContainText(texts);
};

const openTab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name }).click();
async function openPerson(page: Page, name: string) {
  await openTab(page, "Staff");
  await page.locator("[data-staff-row-id]").filter({ hasText: name }).getByText(name).click();
  await expect(page.getByRole("heading", { name, level: 1, exact: true })).toBeVisible();
}
/** The shifts the open person cannot do, post after post: "Kitchen, 22:00 → 06:00". */
async function expectUnavailable(page: Page, shown: number, unavailable: string[]) {
  await expect(page.getByRole("button", { name: /: (Available|Unavailable)$/ })).toHaveCount(shown);
  const blocked = page.getByRole("button", { name: /: Unavailable$/ });
  await expect(blocked).toHaveCount(unavailable.length);
  for (const [i, where] of unavailable.entries()) await expect(blocked.nth(i)).toHaveAccessibleName(`${where}: Unavailable`);
}

async function pickHour(page: Page, which: "Start" | "End", hour: string, minute?: string) {
  await timeButton(page, which).click();
  await page.getByTestId("time-input-hours").getByRole("button", { name: hour, exact: true }).click();
  if (minute) await page.getByTestId("time-input-minutes").getByRole("button", { name: minute, exact: true }).click();
  await page.getByRole("heading", { name: "Operating Range" }).click();
  await expect(page.getByTestId("time-input-hours")).toBeHidden();
  await expect(timeButton(page, which)).toHaveAccessibleName(`${which} ${hour}:${minute ?? "00"}`);
}

const onePost = (overrides: Parameters<typeof solvableRoster>[0] = {}) => solvableRoster({ posts: ["Kitchen"], ...overrides });

test.describe("the card", () => {
  test("closed it sums up the hours and shifts; a tap opens and closes it", async ({ page, openApp }) => {
    await openApp({ seed: onePost() });
    await expect(summary(page)).toContainText("08:00–16:00 · 2 × 4 h");
    await expect(timeButton(page, "Start")).toBeHidden();
    await toggleCard(page);
    await expect(timeButton(page, "Start")).toBeVisible();
    await expect(summary(page)).toBeHidden();
    await toggleCard(page);
    await expect(summary(page)).toBeVisible();
    await expect(timeButton(page, "Start")).toBeHidden();
  });

  test("it is open again after a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: onePost() });
    await toggleCard(page);
    await expect(timeButton(page, "Start")).toBeVisible();
    await reloadApp();
    await expect(timeButton(page, "Start")).toBeVisible();
  });
});

test.describe("operating hours", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: onePost() });
    await toggleCard(page);
  });

  test("a later end makes the shifts longer", async ({ page }) => {
    await pickHour(page, "End", "20");
    await expectRows(page, ["08:00 → 14:00", "14:00 → 20:00"]);
    await toggleCard(page);
    await expect(summary(page)).toContainText("08:00–20:00 · 2 × 6 h");
  });

  test("an end before the start runs past midnight", async ({ page }) => {
    await pickHour(page, "Start", "22");
    await pickHour(page, "End", "06");
    await expectRows(page, ["22:00 → 02:00", "02:00 → 06:00"]);
  });

  test("the new hours survive a reload", async ({ page, reloadApp }) => {
    await pickHour(page, "End", "18");
    await expectRows(page, ["08:00 → 13:00", "13:00 → 18:00"]);
    await reloadApp();
    await expectRows(page, ["08:00 → 13:00", "13:00 → 18:00"]);
    await expect(timeButton(page, "End")).toHaveAccessibleName("End 18:00");
  });

  test("a later start leaves two equal shifts", async ({ page }) => {
    await pickHour(page, "Start", "10");
    await expectRows(page, ["10:00 → 13:00", "13:00 → 16:00"]);
  });

  test("choosing the hour and then the minutes keeps the number of shifts", async ({ page }) => {
    await pickHour(page, "End", "20", "00");
    await expectRows(page, ["08:00 → 14:00", "14:00 → 20:00"]);
  });

  test("choosing the hour and then the minutes works past midnight", async ({ page }) => {
    await pickHour(page, "End", "06", "00");
    await expectRows(page, ["08:00 → 19:00", "19:00 → 06:00"]);
  });
});

test("new hours keep the number of shifts and the assignments", async ({ page, openApp }) => {
  await openApp({ seed: onePost({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
  await toggleCard(page);
  await pickHour(page, "End", "20");
  await expectRows(page, ["Emma", HEBREW_NAME]);
});

test.describe("new hours that cannot keep the number of shifts, with assignments", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: onePost({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
    await toggleCard(page);
    await timeButton(page, "End").click();
    await page.getByTestId("time-input-minutes").getByRole("button", { name: "15", exact: true }).click();
    await expect(confirmDialog(page)).toContainText("This will change to 3 shifts and clear the existing assignments");
    await expect(page.getByTestId("time-input-hours")).toBeHidden();
  });

  for (const way of ["Keep current", "the browser's Back"]) {
    test(`${way} leaves the hours, the shifts and the people`, async ({ page }) => {
      if (way === "Keep current") await confirmDialog(page).getByRole("button", { name: way }).click();
      else await page.goBack();
      await expect(confirmDialog(page)).toBeHidden();
      await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:00");
      await expectRows(page, ["Emma", HEBREW_NAME]);
    });
  }

  test("Change shifts clears them; Undo brings the people and the hours back", async ({ page }) => {
    await confirmDialog(page).getByRole("button", { name: "Change shifts" }).click();
    await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:15");
    await expectRows(page, ["Unassigned", "Unassigned", "Unassigned"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expect(timeButton(page, "End")).toHaveAccessibleName("End 16:00");
    await expectRows(page, ["Emma", HEBREW_NAME]);
  });
});

test.describe("operating hours of a week", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ posts: ["Kitchen"] }), storage: { "tw-roster-period-view": "day" } });
    await toggleCard(page);
    await expectRows(page, ["08:00 → 16:00"]);
  });

  test("a later end makes every day's shift longer", async ({ page }) => {
    await pickHour(page, "End", "20");
    await expectRows(page, ["08:00 → 20:00"]);
  });

  test("an end before the start runs past midnight", async ({ page }) => {
    await pickHour(page, "Start", "22");
    await pickHour(page, "End", "06");
    await expectRows(page, ["22:00 → 06:00"]);
  });
});

test.describe("intensity", () => {
  test("another option re-cuts the day, and it survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: onePost() });
    await toggleCard(page);
    await expect(chips(page)).toHaveText(["18 h", "24 h", "42 h", "81 h", "160.5 h"]);
    await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
    await chip(page, "4×2.0h").click();
    await expect(toasts(page)).toContainText("Changed to 4 shifts");
    await expect(selectedChip(page)).toHaveAccessibleName("4×2.0h");
    await expect(rows(page)).toHaveCount(4);
    await reloadApp();
    await expectRows(page, ["08:00 → 10:00", "10:00 → 12:00", "12:00 → 14:00", "14:00 → 16:00"]);
  });

  test("unavailability stays on the same hours when the number of shifts changes", async ({ page, openApp, reloadApp }) => {
    const staff = [{ name: "Emma", unavailable: { Kitchen: [2] } }, "Liam", "Olivia", HEBREW_NAME];
    await openApp({ seed: onePost({ staff, shifts: 3, startTime: "06:00", endTime: "06:00" }) });
    await toggleCard(page);
    await chip(page, "6×4.0h").click();
    await expect(selectedChip(page)).toHaveAccessibleName("6×4.0h");
    const night = ["Kitchen, 22:00 → 02:00", "Kitchen, 02:00 → 06:00"];
    await openPerson(page, "Emma");
    await expectUnavailable(page, 6, night);
    await reloadApp();
    await openPerson(page, "Emma");
    await expectUnavailable(page, 6, night);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await openPerson(page, "Liam");
    await expectUnavailable(page, 6, []);
  });

  test("Undo brings the former shifts back", async ({ page, openApp }) => {
    await openApp({ seed: onePost() });
    await toggleCard(page);
    await chip(page, "1×8.0h").click();
    await expectRows(page, ["08:00 → 16:00"]);
    await toasts(page).getByRole("button", { name: "Undo" }).click();
    await expectRows(page, ["08:00 → 12:00", "12:00 → 16:00"]);
  });

  test("a weekly roster: an option changes every day", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ posts: ["Kitchen"] }), storage: { "tw-roster-period-view": "day" } });
    await toggleCard(page);
    await chip(page, "2×4.0h").click();
    for (const day of ["Sunday", "Saturday"]) {
      await page.getByRole("tab", { name: day }).click();
      await expectRows(page, ["08:00 → 12:00", "12:00 → 16:00"]);
    }
  });

  test.describe("with assignments", () => {
    test.beforeEach(async ({ page, openApp }) => {
      await openApp({ seed: onePost({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
      await toggleCard(page);
      await chip(page, "4×2.0h").click();
      await expect(confirmDialog(page)).toContainText("This will change to 4 shifts and clear the existing assignments");
    });

    test("Change shifts clears them, and Undo brings them back", async ({ page }) => {
      await confirmDialog(page).getByRole("button", { name: "Change shifts" }).click();
      await expectRows(page, ["Unassigned", "Unassigned", "Unassigned", "Unassigned"]);
      await toasts(page).getByRole("button", { name: "Undo" }).click();
      await expectRows(page, ["Emma", HEBREW_NAME]);
    });

    for (const way of ["Keep current", "the browser's Back"]) {
      test(`${way} changes nothing`, async ({ page }) => {
        if (way === "Keep current") await confirmDialog(page).getByRole("button", { name: way }).click();
        else await page.goBack();
        await expect(confirmDialog(page)).toBeHidden();
        await expect(selectedChip(page)).toHaveAccessibleName("2×4.0h");
        await expectRows(page, ["Emma", HEBREW_NAME]);
      });
    }
  });
});

test.describe("not enough people", () => {
  test("options that need more staff are blocked and explain why", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma", "Liam", "Olivia"], shifts: 1 }) });
    await toggleCard(page);
    const blocked = chip(page, "2×4.0h — Need 1 more staff");
    await expect(blocked).toHaveAttribute("aria-disabled", "true");
    await blocked.click({ force: true });
    await expect(page.getByRole("status").filter({ hasText: "Need 1 more staff or 1 fewer posts" })).toBeVisible();
    await expect(selectedChip(page)).toHaveAccessibleName("1×8.0h");
  });

  test("the roster's own shifts are short of staff: the note says how many", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia"] }) });
    await toggleCard(page);
    await expect(page.getByTestId("intensity-staff-gap")).toHaveText("Need 1 more staff");
  });

  test("the roster's own shifts are short of a qualification: the note names it", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        staff: [{ name: "Emma", qualifications: ["Chef"] }, "Liam", "Olivia", HEBREW_NAME],
      }),
    });
    await toggleCard(page);
    await expect(page.getByTestId("intensity-qualification-gap")).toHaveText(/Missing people qualified as ".?Chef.?": 1$/);
    await expect(selectedChip(page)).toHaveAttribute("aria-disabled", "true");
  });
});
