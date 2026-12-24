import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const people = (page: Page) => page.locator("[data-staff-row-id]");
const title = (page: Page, name: string) => page.getByRole("heading", { name, level: 1, exact: true });
const slots = (page: Page) => page.getByRole("button", { name: /: (Available|Unavailable)$/ });
const slot = (page: Page, where: string) => page.getByRole("button", { name: `${where}:` });
const postHeader = (page: Page, post: string) => page.getByRole("button", { name: new RegExp(`^${post} ?\\d+/\\d+`) });
const action = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const replaceDialog = (page: Page) => page.getByRole("dialog", { name: "Replace the availability?" });

const openStaffTab = (page: Page) => page.getByRole("navigation").getByRole("button", { name: "Staff" }).click();
const openDay = (page: Page, day: string) => page.getByRole("tab", { name: day }).click();

async function openPerson(page: Page, name: string) {
  await people(page).filter({ hasText: name }).getByText(name).click();
  await expect(title(page, name)).toBeVisible();
}

/** Every slot shown, post after post: + available, - not. */
const expectSlots = async (page: Page, expected: string) => {
  await expect(slots(page)).toHaveCount(expected.length);
  for (const [i, shown] of [...expected].entries()) {
    await expect(slots(page).nth(i)).toHaveAccessibleName(shown === "+" ? /: Available$/ : /: Unavailable$/);
  }
};

/** The mark under each day of the week: ● all available, ◐ partly, ○ not at all. */
const expectDays = (page: Page, marks: string) =>
  expect(page.getByRole("tab")).toHaveText([...marks].map((mark) => new RegExp(`${mark}$`)));

test.describe("a day", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openStaffTab(page);
  });

  test("tap a person: their own screen, everything available", async ({ page }) => {
    await openPerson(page, HEBREW_NAME);
    await expect(postHeader(page, "Kitchen")).toContainText("2/2");
    await expectSlots(page, "++++");
    await expect(people(page).first()).toBeHidden();
  });

  test("Back returns to the staff list", async ({ page }) => {
    await openPerson(page, "Emma");
    await action(page, "Back").click();
    await expect(people(page)).toHaveCount(4);
    await expect(people(page).first()).toBeVisible();
    await expect(title(page, "Emma")).toBeHidden();
  });

  test("the browser's Back returns to the staff list, not out of the app", async ({ page }) => {
    await openPerson(page, "Emma");
    await page.goBack();
    await expect(people(page).first()).toBeVisible();
    await expect(title(page, "Emma")).toBeHidden();
  });

  test("a slot turns one shift off and on again", async ({ page }) => {
    await openPerson(page, "Emma");
    await slot(page, "Kitchen, 12:00 → 16:00").click();
    await expectSlots(page, "+-++");
    await expect(postHeader(page, "Kitchen")).toContainText("1/2");
    await slot(page, "Kitchen, 12:00 → 16:00").click();
    await expectSlots(page, "++++");
  });

  test("an edit is only that person's", async ({ page }) => {
    await openPerson(page, "Emma");
    await slot(page, "Bar, 08:00 → 12:00").click();
    await expectSlots(page, "++-+");
    await action(page, "Back").click();
    await openPerson(page, "Liam");
    await expectSlots(page, "++++");
  });

  test("the post's header turns all its shifts off, then on", async ({ page }) => {
    await openPerson(page, "Emma");
    await postHeader(page, "Kitchen").click();
    await expectSlots(page, "--++");
    await postHeader(page, "Kitchen").click();
    await expectSlots(page, "++++");
  });

  test("All Unavailable and All Available run at once when there is no pattern to lose", async ({ page }) => {
    await openPerson(page, "Emma");
    await action(page, "All Unavailable").click();
    await expectSlots(page, "----");
    await action(page, "All Available").click();
    await expectSlots(page, "++++");
    await expect(replaceDialog(page)).toBeHidden();
  });

  test("a custom pattern: Replace overwrites it", async ({ page }) => {
    await openPerson(page, "Emma");
    await slot(page, "Kitchen, 08:00 → 12:00").click();
    await action(page, "All Unavailable").click();
    await expect(replaceDialog(page)).toContainText('"All Unavailable" overwrites every shift');
    await replaceDialog(page).getByRole("button", { name: "Replace" }).click();
    await expect(replaceDialog(page)).toBeHidden();
    await expectSlots(page, "----");
  });

  for (const way of ["Cancel", "the browser's Back"]) {
    test(`a custom pattern: ${way} keeps it and stays on the person`, async ({ page }) => {
      await openPerson(page, "Emma");
      await slot(page, "Kitchen, 08:00 → 12:00").click();
      await action(page, "All Available").click();
      await expect(replaceDialog(page)).toBeVisible();
      if (way === "Cancel") await replaceDialog(page).getByRole("button", { name: "Cancel" }).click();
      else await page.goBack();
      await expect(replaceDialog(page)).toBeHidden();
      await expect(title(page, "Emma")).toBeVisible();
      await expectSlots(page, "-+++");
    });
  }

  test("edits survive a reload", async ({ page, reloadApp }) => {
    await openPerson(page, HEBREW_NAME);
    await slot(page, "Kitchen, 08:00 → 12:00").click();
    await slot(page, "Bar, 12:00 → 16:00").click();
    await expectSlots(page, "-++-");
    await reloadApp();
    await openStaffTab(page);
    await openPerson(page, HEBREW_NAME);
    await expectSlots(page, "-++-");
  });
});

test.describe("a post that needs a qualification", () => {
  const posts = [{ name: "Kitchen", required: ["Chef"] }, "Bar"];

  test("its slots are locked and quick actions leave it alone", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts, qualifications: ["Chef"], staff: [{ name: "Emma", qualifications: ["Chef"] }, "Liam", "Olivia", "Noah"] }) });
    await openStaffTab(page);
    await openPerson(page, "Liam");
    await expect(page.getByTestId("availability-post-locked")).toContainText("Needs: Chef");
    await expect(page.getByTestId("availability-slot-locked")).toHaveCount(2);
    await action(page, "All Unavailable").click();
    await expectSlots(page, "--");
    await action(page, "Back").click();
    await openPerson(page, "Emma");
    await expect(page.getByTestId("availability-post-locked")).toBeHidden();
    await expectSlots(page, "++++");
  });

  test("every post is locked: the quick actions are off", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts: posts.slice(0, 1), qualifications: ["Chef"], staff: ["Emma", "Liam"] }) });
    await openStaffTab(page);
    await openPerson(page, "Emma");
    await expect(slots(page)).toHaveCount(0);
    for (const name of ["All Available", "All Unavailable", "Weekdays only", "Weekends only"]) {
      await expect(action(page, name)).toBeDisabled();
    }
  });
});

test.describe("a week from Sunday", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek() });
    await openStaffTab(page);
    await openPerson(page, "Emma");
  });

  test("a slot changes only the open day", async ({ page }) => {
    await expectDays(page, "●●●●●●●");
    await openDay(page, "Tue");
    await slot(page, "Kitchen, 08:00 → 16:00").click();
    await expectSlots(page, "-+");
    await expectDays(page, "●●◐●●●●");
    await openDay(page, "Wed");
    await expectSlots(page, "++");
  });

  test("the post's header changes only the open day", async ({ page }) => {
    await openDay(page, "Mon");
    await postHeader(page, "Kitchen").click();
    await expectSlots(page, "-+");
    await expectDays(page, "●◐●●●●●");
  });

  test("Weekdays only and Weekends only", async ({ page }) => {
    await action(page, "Weekdays only").click();
    await expectDays(page, "●●●●●○○");
    await action(page, "Weekends only").click();
    await expect(replaceDialog(page)).toContainText('"Weekends only"');
    await replaceDialog(page).getByRole("button", { name: "Replace" }).click();
    await expectDays(page, "○○○○○●●");
  });

  for (const [button, marks] of [
    ["Copy to all days", "◐◐◐◐◐◐◐"],
    ["Copy to weekdays", "◐◐◐◐◐●●"],
    ["Copy to weekend", "◐●●●●◐◐"],
  ]) {
    test(`${button} repeats the open day's pattern`, async ({ page }) => {
      await slot(page, "Kitchen, 08:00 → 16:00").click();
      await action(page, button).click();
      await expectDays(page, marks);
    });
  }

  test("the week's edits survive a reload", async ({ page, reloadApp }) => {
    await action(page, "Weekends only").click();
    await expectDays(page, "○○○○○●●");
    await reloadApp();
    await openStaffTab(page);
    await openPerson(page, "Emma");
    await expectDays(page, "○○○○○●●");
  });
});

test("a week from Wednesday: Weekdays only leaves out Friday and Saturday", async ({ page, openApp }) => {
  await openApp({ seed: solvableWeek({ startDate: "2026-05-06" }) });
  await openStaffTab(page);
  await openPerson(page, "Emma");
  await action(page, "Weekdays only").click();
  await expectDays(page, "●●○○●●●");
});

test("a week from Wednesday: Weekends only keeps just Friday and Saturday", async ({ page, openApp }) => {
  await openApp({ seed: solvableWeek({ startDate: "2026-05-06" }) });
  await openStaffTab(page);
  await openPerson(page, "Emma");
  await action(page, "Weekends only").click();
  await expectDays(page, "○○●●○○○");
});
