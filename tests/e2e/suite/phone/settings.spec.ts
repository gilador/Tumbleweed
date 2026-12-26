import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const html = (page: Page) => page.locator("html");
const tabs = (page: Page) => page.getByRole("navigation").getByRole("button");
const openMenu = (page: Page) => page.getByRole("button", { name: "User menu" }).click();
const settingsItem = (page: Page) => page.getByRole("button", { name: "Settings" });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });

async function openSettings(page: Page) {
  await openMenu(page);
  await settingsItem(page).click();
  await expect(settings(page)).toBeVisible();
}

test.beforeEach(async ({ openApp }) => {
  await openApp({ seed: solvableRoster() });
});

test("user menu: offers settings, the source code and sign-in, and closes on a tap elsewhere", async ({ page }) => {
  await openMenu(page);
  await expect(settingsItem(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  const source = page.getByRole("link", { name: "Source Code" });
  await expect(source).toHaveAttribute("href", "https://github.com/gilador/Tumbleweed");
  await expect(source).toHaveAttribute("target", "_blank");
  await page.getByRole("img", { name: "Tumbleweed" }).click({ force: true });
  await expect(settingsItem(page)).toBeHidden();
});

test("the phone's back button closes the menu, then the settings, without leaving the app", async ({ page }) => {
  await openMenu(page);
  await expect(settingsItem(page)).toBeVisible();
  await page.goBack();
  await expect(settingsItem(page)).toBeHidden();
  await openSettings(page);
  await page.goBack();
  await expect(settings(page)).toBeHidden();
  await expect(tabs(page)).toHaveCount(4);
});

test("settings: no debug sharing, and without a PostHog key nothing is asked or counted", async ({ page }) => {
  await expect(page.getByTestId("analytics-prompt")).toHaveCount(0);
  await openSettings(page);
  await expect(settings(page)).toContainText("Nothing is counted in this browser");
  await expect(settings(page).getByText("debug")).toHaveCount(0);
  await expect(settings(page).getByRole("switch")).toHaveCount(0);
  await expect(settings(page).getByRole("checkbox")).toHaveCount(0);
});

test("language: switching to Hebrew turns the page around, survives a reload, and switches back", async ({
  page,
  reloadApp,
}) => {
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await openMenu(page);
  await page.getByRole("button", { name: "עבור לעברית" }).click();
  await expect(html(page)).toHaveAttribute("dir", "rtl");
  await expect(html(page)).toHaveAttribute("lang", "he");
  await expect(tabs(page)).toHaveText(["שיבוצים", "עמדות", "צוות", "הסמכות"]);

  await reloadApp();
  await expect(html(page)).toHaveAttribute("dir", "rtl");
  await expect(tabs(page).first()).toHaveText("שיבוצים");

  await page.getByRole("button", { name: "תפריט משתמש" }).click();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await expect(tabs(page).first()).toHaveText("Assignments");
});

test("theme: light at first, dark at once when chosen, and still dark after a reload", async ({ page, reloadApp }) => {
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
  await openMenu(page);
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(html(page)).toHaveClass(/\bdark\b/);
  await reloadApp();
  await expect(html(page)).toHaveClass(/\bdark\b/);
  await openMenu(page);
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("theme: System follows the phone, also when it changes", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openMenu(page);
  await page.getByRole("button", { name: "System", exact: true }).click();
  await expect(html(page)).toHaveClass(/\bdark\b/);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("theme: System follows the phone's change with the menu closed", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "System", exact: true }).click();
  await page.getByRole("img", { name: "Tumbleweed" }).click({ force: true });
  await expect(settingsItem(page)).toBeHidden();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html(page)).toHaveClass(/\bdark\b/);
});

for (const { title, hash, text } of [
  { title: "Privacy Policy", hash: "privacy_policy", text: "Information We Collect" },
  { title: "Terms of Service", hash: "term_of_service", text: "Acceptance of Terms" },
]) {
  test(`${title}: its address opens it, also on a fresh load, and closing it cleans the address`, async ({
    page,
    reloadApp,
  }) => {
    const dialog = page.getByRole("dialog", { name: title });
    await page.evaluate((hash) => {
      location.hash = hash;
    }, hash);
    await expect(dialog).toContainText(text);
    await page.reload();
    await expect(dialog).toContainText(text);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    expect(new URL(page.url()).hash).toBe("");
    await reloadApp();
    await expect(dialog).toBeHidden();
  });
}

for (const { language, name, qr } of [
  { language: "en", name: "Settings", qr: "QR code that opens Tumbleweed" },
  { language: "he", name: "הגדרות", qr: "קוד QR שפותח את Tumbleweed" },
] as const) {
  test(`settings: the QR code that opens the app is drawn, and the dialog fits the window (${language})`, async ({ page }) => {
    await openMenu(page);
    if (language === "he") await page.getByRole("button", { name: "עבור לעברית" }).click();
    await page.getByRole("button", { name }).click();
    const dialog = page.getByRole("dialog", { name });
    const code = dialog.getByRole("img", { name: qr });
    await expect(code).toBeInViewport({ ratio: 1 });
    await expect(dialog).toBeInViewport({ ratio: 1 });
    await expect(dialog).toContainText("tumbleweed.gor84.com/app");
    expect(await code.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    const box = (await code.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(150);
    expect(box.height).toBeCloseTo(box.width, 1);
  });
}
