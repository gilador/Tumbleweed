import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { siteDemo, storedData } from "../demo";
import { expect, test } from "../fixtures";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../../../../dist");
const read = (file: string) => readFileSync(join(DIST, file), "utf8");

const headline = (page: Page) => page.getByRole("heading", { level: 1 });
const heroScreen = (page: Page) => page.locator('#heroDesk img[data-shot="d14"]');

test.beforeEach(async ({ context }) => {
  // the landing page's web fonts
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
});

test("the build has the landing page at the root, the app under /app/, its page again under /demo/ and the domain file", () => {
  const landing = read("index.html");
  expect(landing).toContain('data-i18n="hero_title"');
  expect(landing).toContain('href="/app/"');
  expect(landing).not.toContain("gor84.com/tumbleweed");

  const app = read("app/index.html");
  expect(app).toContain('<div id="root">');
  const assets = [...app.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  expect(assets.length).toBeGreaterThan(0);
  for (const asset of assets) {
    expect(asset).toMatch(/^\/app\//);
    expect(existsSync(join(DIST, asset)), asset).toBe(true);
  }

  expect(read("demo/index.html")).toBe(app);

  expect(read("CNAME").trim()).toBe("tumbleweed.gor84.com");
  expect(existsSync(join(DIST, "app/CNAME"))).toBe(false);
});

test("every picture of the landing page is in the build, in both languages", () => {
  const landing = read("index.html");
  const pictures = new Set([...landing.matchAll(/data-file="([^"]+)"/g)].map((m) => m[1]));
  expect(pictures.size).toBeGreaterThan(0);
  const files = [...pictures].flatMap((name) => [`shots/${name}`, `shots/he/${name}`]);
  const direct = [...landing.matchAll(/(?:src|href)="(shots\/[^"]+|\/(?:app|demo)\/[^"]+)"/g)].map((m) => m[1]);
  expect([...files, ...direct].filter((file) => !existsSync(join(DIST, file.split("?")[0])))).toEqual([]);
});

test("the app's service worker is limited to /app/ and does not store the landing page", () => {
  const manifest = JSON.parse(read("app/manifest.webmanifest"));
  expect(manifest).toMatchObject({ start_url: "/app/", scope: "/app/" });
  expect(readdirSync(DIST).filter((name) => name.endsWith(".js"))).toEqual([]);
  const worker = read("app/sw.js");
  expect(worker).toContain("index.html");
  expect(worker).not.toContain("shots/");
  expect(worker).not.toContain("../");
});

test("Go to the app leads from the landing page to the working app", async ({ page }) => {
  await page.goto("/");
  await expect(headline(page)).toHaveText("Stop losing hours to the weekly roster Just say what you need");

  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Go to the app", exact: true }).first().click();
  const app = await opened;
  await expect(app).toHaveURL(/\/app\/\?lang=en$/);
  await expect(app.locator('[data-layout="c"]')).toBeVisible();
  await expect(app.getByTestId("staff-member").first()).toBeVisible();

  const scope = await app.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe("/app/");
  await page.reload();
  await expect(headline(page)).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
});

test("a visit to the demo only registers no service worker and stores nothing", async ({ page }) => {
  await page.goto(siteDemo("en"));
  await expect(page.getByRole("tab", { name: "Corner Bistro" })).toBeVisible();
  await page.getByTestId("find-schedule-button").click();
  await expect(page.getByTestId("find-schedule-button")).toHaveText("Schedule is optimal", { timeout: 30_000 });
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await storedData(page)).toEqual({ databases: {}, local: {} });
});

test("Hebrew shows the Hebrew pictures", async ({ page }) => {
  await page.goto("/");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/ask-/);
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/he\/ask-/);
  await expect.poll(() => heroScreen(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  const bubbles = page.locator("#ai .said");
  await expect(bubbles.first()).toHaveText("נועה לא יכולה מחר");
  await expect(bubbles.first()).toHaveAttribute("dir", "rtl");
  await expect(page.locator("#ai")).not.toContainText("Emma");
});

test("#he and #en in the link choose the language, and the switch keeps the link up to date", async ({ page }) => {
  await page.goto("/#he");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(headline(page)).toHaveText("מספיק לבזבז שעות על סידור העבודה פשוט כותבים מה צריך");
  await expect(heroScreen(page)).toHaveAttribute("src", /^shots\/he\/ask-/);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const entries = await page.evaluate(() => history.length);
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page).toHaveURL(/\/#en$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await expect(page).toHaveURL(/\/#he$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.evaluate(() => { location.hash = "#en"; });
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
});

test("a language in the link wins over the stored choice", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "עברית", exact: true }).click();
  await page.goto("/#en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await page.goto("/#why");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});

test("#terms in the link still opens the Terms dialog", async ({ page }) => {
  await page.goto("/#terms");
  const terms = page.locator("dialog#terms");
  await expect(terms).toBeVisible();
  await terms.locator(".legal-close").click();
  await expect(terms).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
});
