import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { LONG_TEAM, seedRoster } from "../seeds";

const people = (page: Page) => page.getByTestId("staff-member");
const roster = (page: Page) => page.getByTestId("roster-region");
const cells = (page: Page) => roster(page).locator("[data-pi][data-si]");
const TEAM = ["דנה", "יואב", "מאיה", "נועה לוי"];
const seed = () => seedRoster({ name: "קיץ", staff: TEAM, posts: ["מטבח", "בר"] });

async function left(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Not on screen");
  return box.x;
}

test("no language chosen: the app opens in Hebrew, right to left", async ({ page, openApp, reloadApp }) => {
  await openApp({ storage: { "tumbleweed-lang": null } });
  const html = page.locator("html");
  await expect(html).toHaveAttribute("dir", "rtl");
  await expect(html).toHaveAttribute("lang", "he");
  await expect(page.getByTestId("find-schedule-button")).toContainText("מצא סידור");
  await expect(page.getByRole("contentinfo").getByRole("button")).toHaveText(["מדיניות פרטיות", "תנאי שימוש"]);
  await reloadApp();
  await expect(html).toHaveAttribute("dir", "rtl");
});

test("the language in the address counts when none is stored, and is kept", async ({ page, openApp }) => {
  await openApp({ storage: { "tumbleweed-lang": null }, path: "/app/?lang=en" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByTestId("find-schedule-button")).toContainText("Find a schedule");
  await page.goto("/app/");
  await expect(page.getByTestId("find-schedule-button")).toContainText("Find a schedule");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("a stored Hebrew wins over the language in the address", async ({ page, openApp }) => {
  await openApp({ language: "he", path: "/app/?lang=en" });
  await expect(page.locator("html")).toHaveAttribute("lang", "he");
  await expect(page.getByTestId("find-schedule-button")).toContainText("מצא סידור");
});

test("the page is mirrored: staff on the right, the assistant on the left", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  const staff = await left(page.getByTestId("staff-section"));
  const qualifications = await left(page.getByTestId("qualifications-pane"));
  const assistant = await left(page.getByTestId("assistant-column-header"));
  expect(staff).toBeGreaterThan(qualifications);
  expect(qualifications).toBeGreaterThan(assistant);
});

test("add and rename a person", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await page.getByRole("button", { name: "הוספת איש צוות" }).click();
  await expect(page.getByTestId("toast-stack")).toContainText("עובד 5 נוסף לרשימת הצוות");
  await people(page).filter({ hasText: "עובד 5" }).getByRole("button", { name: "עריכת שם" }).click();
  const input = people(page).getByRole("textbox");
  await input.fill("אורי");
  await input.press("Enter");
  await expect(people(page).filter({ hasText: "אורי" })).toBeVisible();
  await reloadApp();
  await expect(people(page).filter({ hasText: "אורי" })).toBeVisible();
});

test("assign a person to a shift, then clear the roster", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await expect(cells(page).first()).toContainText("לחצו לשיבוץ");
  await cells(page).first().click();
  await page.getByRole("dialog", { name: "שיבוץ עובד" }).getByRole("option", { name: "מאיה" }).click();
  await expect(cells(page).first()).toContainText("מאיה");
  await page.getByTestId("clear-assignments-button").click();
  await page.getByRole("dialog").getByRole("button", { name: "נקה", exact: true }).click();
  await expect(cells(page).first()).toContainText("לחצו לשיבוץ");
});

test("find a schedule fills every shift", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await page.getByRole("button", { name: "מצא סידור" }).click();
  await expect(cells(page)).toHaveCount(4);
  await expect(cells(page).filter({ hasText: "לחצו לשיבוץ" })).toHaveCount(0);
  for (const name of TEAM) await expect(cells(page).filter({ hasText: name })).toHaveCount(1);
});

test("availability: a person's cells are named and change in Hebrew", async ({ page, openApp }) => {
  await openApp({ seed: seed(), language: "he" });
  await people(page).filter({ hasText: "יואב" }).click();
  await expect(page.getByTestId("person-pane-title")).toContainText("יואב");
  const cell = page.getByTestId("availability-cell").first();
  await expect(cell).toHaveAccessibleName(/: זמין$/);
  await cell.click();
  await expect(cell).toHaveAccessibleName(/: לא זמין$/);
});

test("the arrow keys follow the mirrored page", async ({ page, openApp }) => {
  await openApp({
    seed: seedRoster({ name: "קיץ", staff: TEAM, posts: ["מטבח"], rosters: [{ name: "חורף", posts: ["בר"] }] }),
    language: "he",
  });
  await page.getByRole("tab", { name: "קיץ" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "חורף" })).toHaveAttribute("aria-selected", "true");

  const line = page.getByTestId("assistant-resize");
  const before = Number(await line.getAttribute("aria-valuenow"));
  await line.press("ArrowRight");
  await expect(line).toHaveAttribute("aria-valuenow", String(before + 16));
});

test("a long staff list has a back to top button named in Hebrew", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ staff: LONG_TEAM, posts: ["מטבח", "בר"] }), language: "he" });
  await people(page).last().scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: "גלול את רשימת הצוות למעלה" })).toBeInViewport();
});
