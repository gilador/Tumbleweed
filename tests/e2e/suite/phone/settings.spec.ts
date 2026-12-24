import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const html = (page: Page) => page.locator("html");
const tabs = (page: Page) => page.getByRole("navigation").getByRole("button");
const openMenu = (page: Page) => page.getByRole("button", { name: "User menu" }).click();
const settingsItem = (page: Page) => page.getByRole("button", { name: "Settings" });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const debugInfo = (page: Page) => settings(page).getByRole("checkbox", { name: "Share debug info" });
const debugConfirm = (page: Page) => page.getByRole("dialog", { name: "Share Debug Information?" });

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
  await debugInfo(page).click();
  await expect(debugConfirm(page)).toBeVisible();
  await page.goBack();
  await expect(debugConfirm(page)).toBeHidden();
  await expect(settings(page)).toBeVisible();
  await page.goBack();
  await expect(settings(page)).toBeHidden();
  await expect(tabs(page)).toHaveCount(4);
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

test("debug info: asks first, then stays on after a reload", async ({ page, reloadApp }) => {
  await openSettings(page);
  await expect(debugInfo(page)).not.toBeChecked();
  await debugInfo(page).click();
  await expect(debugConfirm(page)).toContainText("Session recordings of your screen");
  await debugConfirm(page).getByRole("button", { name: "Enable" }).click();
  await expect(debugConfirm(page)).toBeHidden();
  await expect(debugInfo(page)).toBeChecked();
  await reloadApp();
  await openSettings(page);
  await expect(debugInfo(page)).toBeChecked();
});

test("debug info: cancelling the question leaves it off", async ({ page }) => {
  await openSettings(page);
  await debugInfo(page).click();
  await debugConfirm(page).getByRole("button", { name: "Cancel" }).click();
  await expect(debugConfirm(page)).toBeHidden();
  await expect(debugInfo(page)).not.toBeChecked();
});

test("debug info: turning it off needs no question, and it stays off", async ({ page, reloadApp }) => {
  await openSettings(page);
  await debugInfo(page).click();
  await debugConfirm(page).getByRole("button", { name: "Enable" }).click();
  await debugInfo(page).click();
  await expect(debugInfo(page)).not.toBeChecked();
  await expect(debugConfirm(page)).toBeHidden();
  await reloadApp();
  await openSettings(page);
  await expect(debugInfo(page)).not.toBeChecked();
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
