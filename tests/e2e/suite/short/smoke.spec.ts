import { fakeModel, sendCommand } from "../assistant";
import { DEMO, demoBar } from "../demo";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, LONG_TEAM, solvableRoster } from "../seeds";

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

test("the demo is marked, with nothing to sign in to", async ({ page, openApp }) => {
  await openApp({ path: DEMO });
  await expect(demoBar(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId("demo-chip")).toBeVisible();
  await expect(page.getByTestId("find-schedule-button")).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "User menu" })).toHaveCount(0);
  await expect(page.getByTestId("header-sync")).toHaveCount(0);
});

test("a person the assistant adds is in view once the assistant closes", async ({ page, openApp }) => {
  await fakeModel(page);
  await openApp({ seed: solvableRoster({ staff: LONG_TEAM }) });
  await page.getByTestId("chat-sheet-toggle").click();
  await sendCommand(page, "add zoe");
  await page.getByTestId("chat-yes").click();
  await expect(page.getByTestId("chat-card")).toHaveAttribute("data-state", "applied");
  await page.getByTestId("chat-sheet-close").click();
  await expect(page.getByTestId("staff-member").filter({ hasText: "Zoe" })).toBeInViewport({ ratio: 1 });
});
