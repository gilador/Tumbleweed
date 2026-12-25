import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { LONG_TEAM, seedRoster } from "../seeds";

const TEAM = ["דנה", "יואב", "מאיה", "נועה לוי"];
const tabs = (page: Page) => page.getByRole("navigation").getByRole("button");
const goTo = (page: Page, tab: string) => tabs(page).filter({ hasText: tab }).click();
const people = (page: Page) => page.locator("[data-staff-row-id]");
const emptyShifts = (page: Page) => page.getByRole("button", { name: /לא משובץ/ });
const seed = () => seedRoster({ name: "קיץ", staff: TEAM, posts: ["מטבח", "בר"] });

test("no language chosen: the app opens in Hebrew, right to left", async ({ page, openApp, reloadApp }) => {
  await openApp({ storage: { "tumbleweed-lang": null } });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(html).toHaveAttribute("lang", "he");
  await expect(tabs(page)).toHaveText(["שיבוצים", "עמדות", "צוות", "הסמכות"]);
  await reloadApp();
  await expect(html).toHaveAttribute("dir", "rtl");
});

test("the tabs run from right to left", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  const lefts = await tabs(page).evaluateAll((all) => all.map((tab) => tab.getBoundingClientRect().left));
  expect(lefts).toHaveLength(4);
  expect(lefts).toEqual([...lefts].sort((a, b) => b - a));
});

test("add a post and a person", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await goTo(page, "עמדות");
  await page.getByRole("button", { name: "הוסף עמדה" }).click();
  await expect(page.getByTestId(/^post-requirements-/)).toHaveCount(3);
  await goTo(page, "צוות");
  await page.getByRole("button", { name: "הוספת איש צוות" }).click();
  await expect(page.getByTestId("toast-stack")).toContainText("עובד 5 נוסף לרשימת הצוות");
  await reloadApp();
  await goTo(page, "צוות");
  await expect(people(page)).toHaveCount(5);
});

test("assign a person to a shift", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({ staff: TEAM, posts: ["מטבח", "בר"], assignments: { "מטבח": ["דנה"] } }),
    language: "he",
  });
  await page.getByRole("button", { name: /דנה$/ }).click();
  const sheet = page.getByTestId("reassign-sheet");
  await expect(sheet).toContainText("עדכון שיבוץ עמדה");
  await sheet.getByRole("button", { name: "מאיה" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /מאיה$/ })).toBeVisible();
});

test("find a schedule fills every shift", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await expect(emptyShifts(page)).toHaveCount(4);
  await page.getByTestId("find-schedule-button").click();
  await expect(emptyShifts(page)).toHaveCount(0);
  for (const name of TEAM) await expect(page.getByRole("button", { name: new RegExp(`${name}$`) })).toHaveCount(1);
});

test("availability: a person's shifts are named and change in Hebrew", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await goTo(page, "צוות");
  await people(page).filter({ hasText: "יואב" }).click();
  const slot = page.getByRole("button", { name: /^מטבח, / }).first();
  await expect(slot).toHaveAccessibleName(/: זמין$/);
  await slot.click();
  await expect(slot).toHaveAccessibleName(/: לא זמין$/);
  await page.getByRole("button", { name: "חזרה", exact: true }).click();
  await expect(people(page)).toHaveCount(4);
});

test("a long staff list has a back to top button named in Hebrew", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: LONG_TEAM, posts: ["מטבח", "בר"] }), language: "he" });
  await goTo(page, "צוות");
  await people(page).last().scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "גלול את רשימת הצוות למעלה" })).toBeInViewport();
});
