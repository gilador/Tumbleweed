import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { seedRoster, solvableRoster } from "../seeds";

const tab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name });
const dot = (page: Page, tabId: string) => page.getByTestId(`tab-dot-${tabId}`);

test("opens on Assignments, with the four tabs, the roster name and the assistant strip", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster({ name: "Weekday" }) });
  await expect(page.getByRole("navigation").getByRole("button")).toHaveText([
    "Assignments",
    "Posts",
    "Staff",
    "Qualifications",
  ]);
  await expect(page.getByTestId("shift-times-card")).toBeVisible();
  await expect(page.getByRole("button", { name: "Weekday", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "User menu" })).toBeVisible();
  await expect(page.getByTestId("tab-assistant")).toBeVisible();
});

test("the regular app shows the brand icon without a Dev sticker", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await expect(page.getByRole("img", { name: "Tumbleweed", exact: true })).toBeVisible();
  await expect(page.getByTestId("dev-chip")).toHaveCount(0);
});

test("each tab shows its own screen", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  const screens = {
    Posts: page.getByTestId("posts-add-fab"),
    Staff: page.getByRole("button", { name: "Add staff member" }),
    Qualifications: page.getByTestId("qualifications-tab"),
    Assignments: page.getByTestId("shift-times-card"),
  };
  for (const [name, screen] of Object.entries(screens)) {
    await tab(page, name).click();
    for (const other of Object.values(screens)) {
      if (other === screen) await expect(other).toBeVisible();
      else await expect(other).toBeHidden();
    }
  }
});

test("a reload opens Assignments again, whatever tab was open", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: solvableRoster() });
  await tab(page, "Staff").click();
  await expect(page.getByTestId("shift-times-card")).toBeHidden();
  await reloadApp();
  await expect(page.getByTestId("shift-times-card")).toBeVisible();
});

test("an empty roster marks Posts and Staff as needing setup, until each has something", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: [], posts: [] }) });
  await expect(dot(page, "settings")).toHaveAttribute("data-kind", "setup");
  await expect(dot(page, "staff")).toHaveAttribute("data-kind", "setup");

  await tab(page, "Posts").click();
  await expect(dot(page, "settings")).toBeHidden();
  await page.getByTestId("posts-add-fab").click();
  await tab(page, "Staff").click();
  await expect(dot(page, "settings")).toBeHidden();
  await page.getByRole("button", { name: "Add staff member" }).click();
  await tab(page, "Assignments").click();
  await expect(dot(page, "staff")).toBeHidden();
});

test("too few people for the roster: a red dot on Staff until enough are added", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: ["Emma"], posts: ["Kitchen", "Bar"] }) });
  await expect(dot(page, "staff")).toHaveAttribute("data-kind", "warning");
  await expect(tab(page, "Staff")).toContainText("needs attention");
  await tab(page, "Staff").click();
  await page.getByRole("button", { name: "Add staff member" }).click();
  await tab(page, "Assignments").click();
  await expect(dot(page, "staff")).toBeHidden();
});

test("a roster with enough people has no marks on the tabs", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await expect(page.getByTestId("shift-times-card")).toBeVisible();
  await expect(page.getByTestId(/^tab-dot-/)).toHaveCount(0);
});

test("a person's screen hides the tabs, and the phone's back button returns to the list", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster() });
  await tab(page, "Staff").click();
  await page.locator("[data-staff-row-id]").filter({ hasText: "Liam" }).click();
  await expect(page.getByRole("button", { name: "Back", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toBeHidden();
  await page.goBack();
  await expect(page.getByRole("navigation")).toBeVisible();
  await expect(page.locator("[data-staff-row-id]")).toHaveCount(4);
});
