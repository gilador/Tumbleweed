import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const html = (page: Page) => page.locator("html");
const openMenu = (page: Page) => page.getByRole("button", { name: "User menu" }).click();
const menuItem = (page: Page, name: string) => page.getByTestId("assistant-column-header").getByRole("button", { name });
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });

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

test("settings: no debug sharing, and without a PostHog key nothing is asked or counted", async ({ page }) => {
  await expect(page.getByTestId("analytics-prompt")).toHaveCount(0);
  await openSettings(page);
  await expect(settings(page)).toContainText("Nothing is counted in this browser");
  await expect(settings(page).getByText("debug")).toHaveCount(0);
  await expect(settings(page).getByRole("switch")).toHaveCount(0);
  await expect(settings(page).getByRole("checkbox")).toHaveCount(0);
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

for (const { language, name, qr } of [
  { language: "en", name: "Settings", qr: "QR code that opens Tumbleweed" },
  { language: "he", name: "הגדרות", qr: "קוד QR שפותח את Tumbleweed" },
] as const) {
  test(`settings: the QR code that opens the app is drawn, and the dialog fits the window (${language})`, async ({ page }) => {
    await openMenu(page);
    if (language === "he") await page.getByRole("button", { name: "עבור לעברית" }).click();
    await menuItem(page, name).click();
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
