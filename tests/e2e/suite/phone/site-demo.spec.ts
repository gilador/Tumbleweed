import type { Page } from "@playwright/test";
import { demoBar, installOldRelease, savedRoster, siteDemo, storedData } from "../demo";
import { expect, test } from "../fixtures";

// The "Try it" button of the landing page on a phone, on the built site. Runs in Chrome and on the Safari engine.

const LANGUAGES = [
  {
    lang: "en", dir: "ltr", button: "Try it live", tabs: ["Posts", "Staff"], posts: ["Kitchen", "Floor", "Host"],
    team: ["Ava", "Ben", "Chloe", "Ethan", "James", "Liam", "Lucas", "Mia", "Noah", "Olivia"],
  },
  {
    lang: "he", dir: "rtl", button: "לנסות עכשיו", tabs: ["עמדות", "צוות"], posts: ["מטבח", "שירות", "אירוח"],
    team: ["אווה", "אוליביה", "איתן", "בן", "ג׳יימס", "לוקאס", "ליאם", "מיה", "נוח", "קלואי"],
  },
];

const openTab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name }).click();

for (const { lang, dir, button, tabs, posts, team } of LANGUAGES) {
  test(`Try it live opens the demo full screen in the same tab (${lang})`, async ({ page, context }) => {
    // the landing page's web fonts
    await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.goto(`/#${lang}`);
    const tryIt = page.locator("#try").getByRole("link", { name: button });
    await expect(tryIt).toHaveAttribute("href", siteDemo(lang));
    await tryIt.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.locator("iframe")).toHaveCount(0);

    await tryIt.click();
    await expect(page).toHaveURL(siteDemo(lang));
    expect(context.pages()).toHaveLength(1);
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await openTab(page, tabs[0]);
    await expect(page.getByTestId(/^post-requirements-/)).toContainText(posts);
    await openTab(page, tabs[1]);
    await expect(page.locator("[data-staff-row-id]")).toContainText(team);
  });
}

test("an installed old release of the app cannot answer for the demo, and the demo's bar leads out of it", async ({ page, context, openApp }) => {
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  // the consent question is answered, so that it does not cover the app
  const storage = { "tumbleweed-analytics-consent": JSON.stringify({ version: 1, visits: false, usage: false }) };
  await openApp({ seed: savedRoster(), storage, path: "/app/", waitForShell: false });
  await openTab(page, "Staff");
  await expect(page.locator("[data-staff-row-id]")).toContainText(["Harper", "Oscar", "Ruby", "Zoe"]);
  const before = await installOldRelease(page);

  await page.goto("/#en");
  await page.locator("#try").getByRole("link", { name: "Try it live" }).click();
  await expect(page).toHaveURL(siteDemo("en"));
  await expect(demoBar(page)).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await openTab(page, "Staff");
  await expect(page.locator("[data-staff-row-id]")).toContainText(LANGUAGES[0].team);

  await demoBar(page).getByRole("button", { name: "Start over" }).click();
  await expect(demoBar(page)).toBeVisible();
  await expect(page).toHaveURL(siteDemo("en"));
  await expect(demoBar(page).getByRole("link", { name: "Open the full app" })).toHaveAttribute("href", "/app/?lang=en");
  await demoBar(page).getByRole("link", { name: "Back to the site" }).click();
  await expect(page).toHaveURL("/#en");
  await expect(page.locator("#try")).toBeAttached();
  expect(await storedData(page)).toEqual(before);
});
