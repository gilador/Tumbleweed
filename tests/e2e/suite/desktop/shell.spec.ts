import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { solvableRoster } from "../seeds";

const roster = (page: Page) => page.getByTestId("roster-region");
const staffRow = (page: Page) => page.getByTestId("staff-row");
const maximise = (page: Page) => page.getByTestId("roster-maximize-toggle");
const staffLine = (page: Page) => page.getByRole("separator", { name: "Resize the staff area" });
const assistantLine = (page: Page) => page.getByRole("separator", { name: "Resize the assignment assistant" });

async function sizeOf(line: Locator) {
  await expect(line).toBeVisible();
  return Number(await line.getAttribute("aria-valuenow"));
}

const expectSize = (line: Locator, px: number) =>
  expect.poll(async () => Math.abs((await sizeOf(line)) - px), { message: `size is about ${px}px` }).toBeLessThanOrEqual(1);

async function drag(page: Page, line: Locator, dx: number, dy: number) {
  const box = await line.boundingBox();
  if (!box) throw new Error("The drag line is not on screen");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

test.beforeEach(async ({ openApp }) => {
  await openApp({ seed: solvableRoster() });
});

test("the roster, staff, qualifications and assistant are on screen together", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "Tumbleweed", exact: true })).toBeInViewport();
  await expect(roster(page).getByText("Kitchen").first()).toBeInViewport();
  await expect(page.getByTestId("staff-member").first()).toBeInViewport();
  await expect(page.getByTestId("availability-placeholder")).toBeInViewport();
  await expect(page.getByTestId("qualifications-pane")).toBeInViewport();
  await expect(page.getByTestId("chat-input")).toBeInViewport();
  await expect(page.getByTestId("find-schedule-button")).toBeInViewport();
});

test("the regular app shows the brand icon without a Dev sticker", async ({ page }) => {
  await expect(page.getByAltText("Tumbleweed Icon", { exact: true })).toBeVisible();
  await expect(page.getByTestId("dev-chip")).toHaveCount(0);
});

test("maximise: the roster takes the whole page, and the same button brings everything back", async ({ page }) => {
  const before = await roster(page).boundingBox();
  await maximise(page).click();
  await expect(page.getByRole("button", { name: "Back to the normal view" })).toHaveAttribute("aria-pressed", "true");
  await expect(staffRow(page)).toBeHidden();
  await expect(page.getByTestId("chat-input")).toBeHidden();
  await expect(staffLine(page)).toBeHidden();
  const full = await roster(page).boundingBox();
  expect(full!.width).toBeGreaterThan(before!.width + 200);
  expect(full!.height).toBeGreaterThan(before!.height + 150);

  await maximise(page).click();
  await expect(page.getByRole("button", { name: "Maximise the roster" })).toHaveAttribute("aria-pressed", "false");
  await expect(staffRow(page)).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect.poll(async () => (await roster(page).boundingBox())!.width).toBeCloseTo(before!.width, 0);
});

test("maximise keeps the selected person and the text typed to the assistant", async ({ page }) => {
  await page.getByTestId("staff-member").filter({ hasText: "Liam" }).click();
  await page.getByTestId("chat-input").fill("put Emma in the kitchen");
  await maximise(page).click();
  await expect(staffRow(page)).toBeHidden();
  await maximise(page).click();
  await expect(page.getByTestId("person-pane-title")).toContainText("Liam");
  await expect(page.getByTestId("chat-input")).toHaveValue("put Emma in the kitchen");
});

test("a reload opens the normal view again after maximising", async ({ page, reloadApp }) => {
  await maximise(page).click();
  await expect(staffRow(page)).toBeHidden();
  await reloadApp();
  await expect(staffRow(page)).toBeVisible();
});

test("drag the staff line: the staff area grows, and keeps its size after a reload", async ({ page, reloadApp }) => {
  const before = await sizeOf(staffLine(page));
  await drag(page, staffLine(page), 0, -60);
  await expectSize(staffLine(page), before + 60);
  expect((await staffRow(page).boundingBox())!.height).toBeCloseTo(before + 60, -1);
  await reloadApp();
  await expectSize(staffLine(page), before + 60);
});

test("a first visit opens the assistant at its smallest size", async ({ page }) => {
  await expectSize(assistantLine(page), Number(await assistantLine(page).getAttribute("aria-valuemin")));
});

test("drag the assistant line: the assistant widens, and keeps its size after a reload", async ({ page, reloadApp }) => {
  const before = await sizeOf(assistantLine(page));
  await drag(page, assistantLine(page), -80, 0);
  await expectSize(assistantLine(page), before + 80);
  await reloadApp();
  await expectSize(assistantLine(page), before + 80);
});

for (const { name, line, over } of [
  { name: "staff area", line: staffLine, over: [0, 1] },
  { name: "assistant", line: assistantLine, over: [1, 0] },
]) {
  test(`the ${name} stops at its smallest and largest size`, async ({ page }) => {
    const limit = async (which: "min" | "max") => Number(await line(page).getAttribute(`aria-value${which}`));
    await drag(page, line(page), 700 * over[0], 700 * over[1]);
    await expectSize(line(page), await limit("min"));
    await drag(page, line(page), -1000 * over[0], -700 * over[1]);
    await expectSize(line(page), await limit("max"));
    await expect(roster(page)).toBeInViewport();
  });
}

test("the lines also move with the arrow keys", async ({ page }) => {
  const staff = await sizeOf(staffLine(page));
  await staffLine(page).press("ArrowUp");
  await expectSize(staffLine(page), staff + 16);
  await staffLine(page).press("ArrowDown");
  await expectSize(staffLine(page), staff);

  const assistant = await sizeOf(assistantLine(page));
  await assistantLine(page).press("ArrowLeft");
  await expectSize(assistantLine(page), assistant + 16);
  await assistantLine(page).press("ArrowRight");
  await expectSize(assistantLine(page), assistant);
});

test("a narrow window switches to the phone layout and back, with the same data", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await expect(page.getByRole("navigation")).toBeVisible();
  await expect(roster(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Kitchen" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("navigation")).toBeHidden();
  await expect(roster(page).getByText("Kitchen").first()).toBeVisible();
});
