import { test, expect, Locator, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// The desktop roster is a row of cards that scrolls sideways. A sideways wheel/trackpad scroll has to
// move it wherever the pointer is: a card's inner list may keep only its vertical scroll to itself.
// Hebrew, so the row scrolls toward negative scrollLeft.

function seed() {
  const names = ["משלוחים", "Bar", "אחראי משמרת לילה", "מטבח", "Hosting", "קופה", "Dishwashing", "מלצרים", "ניקיון"];
  const posts = names.map((value, i) => ({ id: `p${i}`, value }));
  const hours = ["06:00", "10:00", "14:00", "18:00"].map((value, i) => ({ id: `hour-${i + 1}`, value }));
  const grid = posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
  return {
    rosters: [
      {
        id: "r1",
        name: "",
        posts,
        hours,
        assignments: posts.map((_, p) => hours.map((_, h) => `u${(p + h) % 14}`)),
        manuallyEditedSlots: {},
        customCellDisplayNames: {},
        scheduleMode: "24h",
        startTime: "06:00",
        endTime: "22:00",
        startDate: "2026-05-03",
        cachedWeeklyState: null,
      },
    ],
    activeRosterId: "r1",
    userShiftData: Array.from({ length: 14 }, (_, i) => ({
      user: { id: `u${i}`, name: i % 2 ? `מאיה ${i}` : `Alexandria Montgomery ${i}` },
      constraints: grid,
      constraintsByRoster: { r1: grid },
      totalAssignments: 0,
    })),
    hasInitialized: true,
    selectedShiftCount: 4,
  };
}

async function open(page: Page, view: "post" | "time") {
  await installInitScript(page);
  await page.addInitScript(() => {
    localStorage.setItem("tumbleweed-lang", "he");
    localStorage.removeItem("ui.layoutVariant"); // the layout people get, not the old specs' one
  });
  await seedShiftState(page, seed());
  await page.goto("/");
  await page.locator(`[data-group="${view}"]`).click();

  const row = page.locator(".schedule-scroll");
  await expect(row.locator(".m-shift-block")).toHaveCount(view === "post" ? 9 : 4);
  // the row scrolls smoothly; without that the position read after a wheel is the final one
  await row.evaluate((el: HTMLElement) => (el.style.scrollBehavior = "auto"));
  expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  expect(await scrollLeft(row)).toBe(0);
  return row;
}

const scrollLeft = (row: Locator) => row.evaluate((el) => el.scrollLeft);

/** The second card: fully in view, and away from the scroll buttons at the row's edges. */
const card = (row: Locator) => row.locator(".m-shift-block").nth(1);

async function pointAt(page: Page, target: Locator) {
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

async function expectSidewaysWheelMovesRow(page: Page, row: Locator) {
  await page.mouse.wheel(-600, 0);
  await expect.poll(() => scrollLeft(row)).toBeLessThan(0);
}

test.use({ viewport: { width: 1440, height: 900 } });

for (const view of ["post", "time"] as const) {
  test.describe(`sideways scroll, by ${view}`, () => {
    test("with the pointer over a card's rows", async ({ page }) => {
      const row = await open(page, view);
      await pointAt(page, card(row).locator("> .overflow-y-auto .row").first());
      await expectSidewaysWheelMovesRow(page, row);
    });

    test("with the pointer over a card's header", async ({ page }) => {
      const row = await open(page, view);
      await pointAt(page, card(row).locator(".head"));
      await expectSidewaysWheelMovesRow(page, row);
    });

    test("with the pointer over the empty area below the cards", async ({ page }) => {
      const row = await open(page, view);
      const area = (await row.boundingBox())!;
      const block = (await card(row).boundingBox())!;
      const gap = area.y + area.height - (block.y + block.height);
      test.skip(gap < 8, "the cards fill the row's height at this size");
      await page.mouse.move(block.x + block.width / 2, block.y + block.height + gap / 2);
      await expectSidewaysWheelMovesRow(page, row);
    });

    test("a vertical wheel over a card's rows does not move the row sideways", async ({ page }) => {
      const row = await open(page, view);
      await pointAt(page, card(row).locator("> .overflow-y-auto .row").first());
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(500); // nothing should happen, so there is no state to wait for
      expect(await scrollLeft(row)).toBe(0);
    });
  });
}
