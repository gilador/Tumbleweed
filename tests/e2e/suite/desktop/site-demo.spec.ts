import type { Page } from "@playwright/test";
import { demoBar, installOldRelease, savedRoster, siteDemo, storedData } from "../demo";
import { expect, test } from "../fixtures";

// The "Try it" window of the landing page, on the built site. Runs in Chrome and on the Safari engine.

const TEAM = ["Ava", "Ben", "Chloe", "Ethan", "James", "Liam", "Lucas", "Mia", "Noah", "Olivia"];
const HEBREW_TEAM = ["אווה", "אוליביה", "איתן", "בן", "ג׳יימס", "לוקאס", "ליאם", "מיה", "נוח", "קלואי"];

const frame = (page: Page) => page.locator("#try iframe");
const demo = (page: Page) => page.frameLocator("#try iframe");
const people = (page: Page) => demo(page).getByTestId("staff-member");
const posts = (page: Page) => demo(page).locator('[data-card-id^="post-"]');
const tryIt = (page: Page) => page.locator("#try").getByRole("link", { name: "Try it live" });
const switchTo = (page: Page, name: "EN" | "עברית") => page.getByRole("button", { name, exact: true }).click();

/** The scripts and frames of the app that `page` asks for, filled as they come. */
function appLoads(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/(app|demo)\//.test(pathname) && request.resourceType() !== "image") urls.push(request.url());
  });
  return urls;
}

const scrollTop = (page: Page) => page.evaluate(() => window.scrollY);
const showWindow = (page: Page) => page.locator("#tryStage").evaluate((el) => el.scrollIntoView({ block: "center" }));

async function openWindow(page: Page) {
  await page.goto("/");
  await tryIt(page).click();
  await expect(people(page)).toHaveCount(TEAM.length);
  await showWindow(page);
}

/** The window shows the whole 1280x800 app, scaled to the place the poster had. */
async function expectFits(page: Page) {
  await expect
    .poll(async () => {
      const [stage, app] = [await page.locator("#tryStage").boundingBox(), await frame(page).boundingBox()];
      return Math.max(...(["x", "y", "width", "height"] as const).map((side) => Math.abs(stage![side] - app![side])));
    })
    .toBeLessThan(1);
  const inside = await demo(page).locator("html").evaluate(() => [window.innerWidth, window.innerHeight]);
  expect(inside).toEqual([1280, 800]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

// The page scrolls at once instead of smoothly, so a click never meets a moving window.
test.use({ contextOptions: { reducedMotion: "reduce" } });

test.beforeEach(async ({ context }) => {
  // the landing page's web fonts
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});

test("nothing of the app is loaded before the click, not even after scrolling the whole page", async ({ page }) => {
  const loads = appLoads(page);
  await page.goto("/");
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= height; y += 600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await expect.poll(() => scrollTop(page)).toBeGreaterThanOrEqual(Math.min(y, height - 800) - 1);
  }
  await page.waitForLoadState("networkidle");
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(loads).toEqual([]);

  await tryIt(page).click();
  await expect(people(page)).toHaveCount(TEAM.length);
  expect(loads.length).toBeGreaterThan(0);
});

test("Try it live opens the app in the window, whole and in its desktop layout", async ({ page }) => {
  await page.goto("/");
  await tryIt(page).scrollIntoViewIfNeeded();
  const poster = await page.locator("#tryStage").boundingBox();
  const size = { width: poster!.width, height: poster!.height };
  await tryIt(page).click();

  await expect(frame(page)).toHaveAttribute("src", siteDemo("en"));
  await expect(frame(page)).toHaveAttribute("title", /Tumbleweed demo/);
  await expect(demo(page).locator('[data-layout="c"]')).toBeVisible();
  await expect(demo(page).getByRole("tab", { name: "Corner Bistro" })).toBeVisible();
  await expect(posts(page)).toContainText(["Kitchen", "Floor", "Host"]);
  await expect(people(page)).toContainText(TEAM);
  await expect(tryIt(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("IFRAME");

  await expectFits(page);
  expect(await page.locator("#tryStage").boundingBox()).toMatchObject(size);
  await page.setViewportSize({ width: 1120, height: 800 });
  await expectFits(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expectFits(page);
});

// ChatPanel scrolls to its last message with scrollIntoView, which also scrolls the page around the window.
test("opening the window does not scroll the page", async ({ page }) => {
  await page.goto("/");
  await showWindow(page);
  const before = await scrollTop(page);
  await tryIt(page).click();
  await expect(people(page)).toHaveCount(TEAM.length);
  await expect(demo(page).getByTestId("chat-input")).toBeVisible();
  expect(await scrollTop(page)).toBe(before);
});

test("the page's language switch reloads the window in the other language", async ({ page }) => {
  await openWindow(page);
  await switchTo(page, "עברית");
  await expect(frame(page)).toHaveCount(1);
  await expect(frame(page)).toHaveAttribute("src", siteDemo("he"));
  await expect(demo(page).locator("html")).toHaveAttribute("dir", "rtl");
  await expect(people(page)).toContainText(HEBREW_TEAM);
  await expect(posts(page)).toContainText(["מטבח", "שירות", "אירוח"]);
  await expectFits(page);

  await switchTo(page, "EN");
  await expect(frame(page)).toHaveAttribute("src", siteDemo("en"));
  await expect(people(page)).toContainText(TEAM);
});

test("what is done in the window is not stored, and does not use up the page's Back button", async ({ page }) => {
  await openWindow(page);
  const entries = await page.evaluate(() => history.length);
  await demo(page).getByTestId("staff-add").click();
  await expect(people(page)).toHaveCount(TEAM.length + 1);
  await people(page).filter({ hasText: "Ben" }).click({ button: "right" });
  await demo(page).getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: "Delete" }).click();
  const dialog = demo(page).getByRole("dialog", { name: "Delete Ben?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await switchTo(page, "עברית");
  await expect(people(page)).toContainText(HEBREW_TEAM);
  expect(await page.evaluate(() => history.length)).toBe(entries);

  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  // the page's own language choice is all there is
  expect(await storedData(page)).toEqual({ databases: {}, local: { "tumbleweed-landing-lang": "he" } });
});

test("an installed old release of the app cannot answer for the window", async ({ page, openApp }) => {
  await openApp({ seed: savedRoster(), path: "/app/", waitForShell: false });
  await expect(page.getByTestId("staff-member")).toContainText(["Harper", "Oscar", "Ruby", "Zoe"]);
  const before = await installOldRelease(page);

  await openWindow(page);
  await expect(people(page)).toContainText(TEAM);
  await expect(demoBar(demo(page))).toBeVisible();
  expect(await demo(page).locator("html").evaluate(() => navigator.serviceWorker.controller)).toBeNull();

  await demo(page).getByTestId("staff-add").click();
  await expect(people(page)).toHaveCount(TEAM.length + 1);
  await demo(page).getByTestId("find-schedule-button").click();
  await expect(demo(page).getByTestId("find-schedule-button")).toHaveText("Schedule is optimal", { timeout: 30_000 });
  await demoBar(demo(page)).getByRole("button", { name: "Start over" }).click();
  await expect(people(page)).toHaveCount(TEAM.length);
  expect(await storedData(page)).toEqual(before);
});

test("the poster and the links to the app follow the page's language", async ({ page }) => {
  const links = page.locator('a[href^="/app/"]');
  const poster = page.locator("#tryOpen img");
  for (const [lang, picture] of [["en", "shots/try-demo.webp"], ["he", "shots/he/try-demo.webp"]] as const) {
    await page.goto(`/#${lang}`);
    await expect(poster).toHaveAttribute("src", picture);
    await expect(links).toHaveCount(2);
    for (const link of await links.all()) await expect(link).toHaveAttribute("href", `/app/?lang=${lang}`);
  }
  await switchTo(page, "EN");
  await expect(poster).toHaveAttribute("src", "shots/try-demo.webp");
  for (const link of await links.all()) await expect(link).toHaveAttribute("href", "/app/?lang=en");
});
