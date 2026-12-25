import type { Page } from "@playwright/test";
import { ANSWER, expect, expectOnlyAllowed, ID, kept, names, settle, test } from "../analytics";
import { DEMO } from "../demo";
import { seedRoster } from "../seeds";

const STAFF = ["Emma", "Liam", "Olivia", "נועה לוי"];
const NAMES = /Emma|Liam|Olivia|נועה|Kitchen|Terrace|Post 3|Member 5/;

const prompt = (page: Page) => page.getByTestId("analytics-prompt");
const save = (page: Page) => prompt(page).getByRole("button", { name: "Save choice" }).click();
const openTab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name }).click();
const seed = () => seedRoster({ staff: STAFF, posts: ["Kitchen", "Bar"], shifts: 2 });

test("the question is a dialog that fits the screen; closed unanswered, it keeps nothing and asks again", async ({
  page,
  openApp,
  reloadApp,
  sent,
}) => {
  await openApp({ seed: seed() });
  await expect(page.getByRole("dialog", { name: "Help make Tumbleweed better" })).toBeVisible();
  await expect(prompt(page)).toBeInViewport({ ratio: 1 });
  await prompt(page).getByRole("button", { name: "Close" }).click();
  await expect(prompt(page)).toHaveCount(0);
  await openTab(page, "Staff");
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });

  await reloadApp();
  await expect(prompt(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(prompt(page)).toHaveCount(0);
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });
});

test("in Hebrew on a small phone the dialog and its button stay on screen", async ({ page, openApp }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await openApp({ seed: seed(), language: "he" });
  await expect(prompt(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("switch")).toHaveCount(2);
  await expect(prompt(page).getByRole("button", { name: "שמירת הבחירה" })).toBeInViewport({ ratio: 1 });
});

test("on a first visit the question is the only dialog; the cloud sync notice waits under it", async ({ page, openApp }) => {
  await openApp({ seed: seed(), storage: { "tumbleweed-drive-connect-dismissed": null } });
  const notice = page.getByTestId("drive-notice");
  const driveDialog = page.getByRole("dialog", { name: "Enable Cloud Sync", includeHidden: true });
  await expect(prompt(page)).toBeVisible();
  await expect(notice).toBeAttached();
  await expect(driveDialog).toHaveCount(0);
  await save(page);
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openTab(page, "Staff");
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});

test("a session on the phone sends no names, no texts and no ids of people", async ({ page, openApp, sent }) => {
  await openApp({ seed: seed() });
  await save(page);
  await openTab(page, "Posts");
  await page.getByRole("button", { name: "Add Post" }).click();
  await page.getByTestId(/^post-requirements-/).filter({ hasText: "Bar" }).locator("..").getByRole("button", { name: "Rename position" }).click();
  await page.getByRole("textbox").fill("Terrace");
  await page.getByRole("textbox").press("Enter");
  await openTab(page, "Staff");
  await page.getByRole("button", { name: "Add staff member" }).click();
  await page.locator("[data-staff-row-id]").filter({ hasText: "Emma" }).click();
  await expect.poll(() => names(sent)).toContain("staff-detail-open");
  await page.getByRole("button", { name: "Back" }).click();
  await openTab(page, "Assignments");
  await page.getByTestId("find-schedule-button").click();
  await expect.poll(() => names(sent), { timeout: 30_000 }).toContain("optimizer-run-multi");

  expectOnlyAllowed(sent, "app", "local");
  expect(names(sent)).toEqual(expect.arrayContaining(["$pageview", "post-add", "staff-detail-open", "staff-detail-back"]));
  for (const { body } of sent) expect(body).not.toMatch(NAMES);
  expect(await kept(page)).toEqual({ local: [ANSWER, ID], session: [], cookie: "" });
});

test("the settings hold the two switches, and visits off removes the id", async ({ page, openApp, sent }) => {
  await openApp({ seed: seed(), storage: { [ANSWER]: JSON.stringify({ version: 1, visits: true, usage: true }) } });
  await expect.poll(() => names(sent)).toEqual(["$pageview"]);
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("switch", { name: "Usage" })).toBeChecked();
  await page.getByRole("switch", { name: "Visits" }).click();
  await expect(page.getByRole("switch", { name: "Usage" })).toBeDisabled();
  expect((await kept(page)).local).toEqual([ANSWER]);
});

test("the demo without an answer asks nothing, invites to nothing and sends nothing", async ({ page, openApp, sent }) => {
  await openApp({ path: DEMO, storage: { "tumbleweed-drive-connect-dismissed": null } });
  await openTab(page, "Staff");
  await page.getByRole("button", { name: "Add staff member" }).click();
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const id of ["analytics-prompt", "drive-notice", "drive-pending-dot", "app-update-notice"]) await expect(page.getByTestId(id)).toHaveCount(0);
  expect(names(sent)).toEqual([]);
});
