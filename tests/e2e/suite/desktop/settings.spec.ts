import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const html = (page: Page) => page.locator("html");
const openMenu = (page: Page) => page.getByRole("button", { name: "User menu" }).click();
const menuItem = (page: Page, name: string) => page.getByTestId("assistant-column-header").getByRole("button", { name });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const debugInfo = (page: Page) => settings(page).getByRole("checkbox", { name: "Share debug info" });
const debugConfirm = (page: Page) => page.getByRole("dialog", { name: "Share Debug Information?" });

async function openSettings(page: Page) {
  await openMenu(page);
  await menuItem(page, "Settings").click();
  await expect(settings(page)).toBeVisible();
}

test.beforeEach(async ({ openApp }) => {
  await openApp({ seed: solvableRoster() });
});

test("user menu: offers settings, the source code and sign-in, and closes on a click elsewhere", async ({ page }) => {
  await openMenu(page);
  await expect(menuItem(page, "Settings")).toBeVisible();
  await expect(menuItem(page, "Sign in with Google")).toBeVisible();
  const source = page.getByRole("link", { name: "Source Code" });
  await expect(source).toHaveAttribute("href", "https://github.com/gilador/Tumbleweed");
  await expect(source).toHaveAttribute("target", "_blank");
  await page.getByTestId("availability-placeholder").click();
  await expect(menuItem(page, "Settings")).toBeHidden();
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
  await expect(page.getByTestId("find-schedule-button")).toContainText("מצא סידור");

  await reloadApp();
  await expect(html(page)).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("find-schedule-button")).toContainText("מצא סידור");

  await page.getByRole("button", { name: "תפריט משתמש" }).click();
  await page.getByRole("button", { name: "Switch to English" }).click();
  await expect(html(page)).toHaveAttribute("dir", "ltr");
  await expect(page.getByTestId("find-schedule-button")).toContainText("Find a schedule");
});

test("language: names the user typed stay as they are", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "עבור לעברית" }).click();
  await expect(html(page)).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("staff-member").filter({ hasText: "Emma" })).toBeVisible();
  await expect(page.getByTestId("roster-region").getByText("Kitchen").first()).toBeVisible();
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

test("theme: System follows the computer, also when it changes and after a reload", async ({ page, reloadApp }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
  await openMenu(page);
  await page.getByRole("button", { name: "System", exact: true }).click();
  await expect(html(page)).toHaveClass(/\bdark\b/);
  await reloadApp();
  await expect(html(page)).toHaveClass(/\bdark\b/);
  await openMenu(page);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(html(page)).not.toHaveClass(/\bdark\b/);
});

test("theme: System follows the computer's change with the menu closed", async ({ page }) => {
  await openMenu(page);
  await page.getByRole("button", { name: "System", exact: true }).click();
  await page.getByTestId("availability-placeholder").click();
  await expect(menuItem(page, "Settings")).toBeHidden();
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

test("debug info: cancelling the question leaves it off", async ({ page, reloadApp }) => {
  await openSettings(page);
  await debugInfo(page).click();
  await debugConfirm(page).getByRole("button", { name: "Cancel" }).click();
  await expect(debugConfirm(page)).toBeHidden();
  await expect(debugInfo(page)).not.toBeChecked();
  await reloadApp();
  await openSettings(page);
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

test("settings: Close closes the dialog", async ({ page }) => {
  await openSettings(page);
  await settings(page).getByRole("button", { name: "Close" }).first().click();
  await expect(settings(page)).toBeHidden();
});

for (const { title, hash, text } of [
  { title: "Privacy Policy", hash: "#privacy_policy", text: "Information We Collect" },
  { title: "Terms of Service", hash: "#term_of_service", text: "Acceptance of Terms" },
]) {
  test(`${title}: opens from the footer, and closing it cleans the address`, async ({ page }) => {
    await page.getByRole("contentinfo").getByRole("button", { name: title }).click();
    const dialog = page.getByRole("dialog", { name: title });
    await expect(dialog).toContainText(text);
    expect(new URL(page.url()).hash).toBe(hash);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    expect(new URL(page.url()).hash).toBe("");
    await page.getByRole("contentinfo").getByRole("button", { name: title }).click();
    await expect(dialog).toBeVisible();
  });
}
