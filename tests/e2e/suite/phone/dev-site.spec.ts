import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const icon = (page: Page) => page.getByRole("img", { name: "Tumbleweed", exact: true });
const chip = (page: Page) => page.getByTestId("dev-chip");

// the consent question is answered, so that it does not cover the brand icon
const storage = { "tumbleweed-analytics-consent": JSON.stringify({ version: 1, visits: false, usage: false }) };

async function iconBox(page: Page) {
  await expect(icon(page)).toBeVisible();
  await expect(icon(page)).toHaveJSProperty("complete", true);
  return (await icon(page).boundingBox())!;
}

for (const { language, name } of [
  { language: "en", name: "English" },
  { language: "he", name: "Hebrew" },
] as const) {
  test(`${name}: a Dev sticker sits on the brand icon's top right corner, on screen`, async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster(), language, storage });
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).toHaveText("Dev");
    const brand = await iconBox(page);
    const sticker = (await chip(page).boundingBox())!;

    expect(sticker.x).toBeLessThan(brand.x + brand.width);
    expect(sticker.x + sticker.width).toBeGreaterThan(brand.x);
    expect(sticker.y).toBeLessThan(brand.y + brand.height);
    expect(sticker.y + sticker.height).toBeGreaterThan(brand.y);
    expect(sticker.x + sticker.width / 2).toBeGreaterThan(brand.x + brand.width / 2);
    expect(sticker.y + sticker.height / 2).toBeLessThan(brand.y + brand.height / 2);

    expect(sticker.x).toBeGreaterThanOrEqual(0);
    expect(sticker.y).toBeGreaterThanOrEqual(0);
    expect(sticker.x + sticker.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });

  test(`${name}: the sticker does not move or resize the brand icon`, async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster(), language, storage });
    await expect(chip(page)).toBeVisible();
    const withSticker = await iconBox(page);

    const regular = test.info().config.projects.find((p) => p.name === "suite-phone")!.use.baseURL!;
    await page.goto(regular);
    await expect.poll(() => iconBox(page)).toEqual(withSticker);
    await expect(chip(page)).toHaveCount(0);
  });
}
