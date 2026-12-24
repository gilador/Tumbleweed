import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster } from "../seeds";

test("shows the staff and the roster side by side, with the solve button", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await expect(page.getByTestId("staff-member")).toContainText(["Emma", "Liam", "Olivia", HEBREW_NAME]);
  const roster = page.getByTestId("roster-region");
  await expect(roster.getByText("Kitchen").first()).toBeVisible();
  await expect(roster.getByText("Bar").first()).toBeVisible();
  await expect(page.getByTestId("find-schedule-button")).toBeInViewport();
});

test("the assistant opens over the staff and closes again", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await expect(page.getByTestId("chat-input")).toBeHidden();
  await page.getByTestId("chat-sheet-toggle").click();
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect(page.getByTestId("staff-member").first()).toBeHidden();
  await page.getByTestId("chat-sheet-close").click();
  await expect(page.getByTestId("chat-input")).toBeHidden();
  await expect(page.getByTestId("staff-member").first()).toBeVisible();
});
