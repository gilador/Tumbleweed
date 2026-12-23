import { test, expect, Locator, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// The two arrows that scroll the desktop roster's row of cards stand beside the cards: the start one
// in the "+" column, under the "+"; the end one in the roster box's own padding, 4px from its edge,
// covering the cards only by what does not fit there.

function seed(scheduleMode: "24h" | "7d") {
  const names = ["משלוחים", "Bar", "אחראי משמרת לילה", "מטבח", "Hosting", "קופה", "Dishwashing", "מלצרים", "ניקיון"];
  const posts = names.map((value, i) => ({ id: `p${i}`, value }));
  const times = ["06:00", "10:00", "14:00", "18:00"];
  const hours =
    scheduleMode === "7d"
      ? Array.from({ length: 7 }, (_, d) => times.map((time, h) => ({ id: `d${d}-h${h}`, value: `${d}·${time}` }))).flat()
      : times.map((value, i) => ({ id: `hour-${i + 1}`, value }));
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
        scheduleMode,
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

type Language = "he" | "en";
type View = "post" | "time";

async function open(page: Page, language: Language, view: View, scheduleMode: "24h" | "7d" = "24h") {
  await installInitScript(page);
  await page.addInitScript((lang) => {
    localStorage.setItem("tumbleweed-lang", lang);
    localStorage.removeItem("ui.layoutVariant"); // the layout people get, not the old specs' one
  }, language);
  await seedShiftState(page, seed(scheduleMode));
  await page.goto("/");
  await page.locator(`[data-group="${view}"]`).click();
  await expect(page.locator(".schedule-scroll .m-shift-block")).toHaveCount(view === "post" ? 9 : 4);
}

/** Both arrows show only between the row's two ends. */
async function scrollToMiddle(page: Page) {
  await page.locator(".schedule-scroll").evaluate((el: HTMLElement) => {
    el.style.scrollBehavior = "auto";
    el.style.scrollSnapType = "none"; // the middle, not the nearest card
    const middle = Math.floor((el.scrollWidth - el.clientWidth) / 2);
    el.scrollLeft = getComputedStyle(el).direction === "rtl" ? -middle : middle;
  });
  await expect(page.getByTestId("schedule-scroll-start")).toBeVisible();
  await expect(page.getByTestId("schedule-scroll-end")).toBeVisible();
}

type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (target: Locator) => (await target.boundingBox())!;
const overlapX = (a: Box, b: Box) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
const overlapY = (a: Box, b: Box) => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
const intersects = (a: Box, b: Box) => overlapX(a, b) > 0 && overlapY(a, b) > 0;

/** The arrow itself is what is on screen, at its centre and just inside each of its sides. */
const isOnTop = (arrow: Locator) =>
  arrow.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
    return [[cx, cy], [left + 2, cy], [right - 2, cy], [cx, top + 2], [cx, bottom - 2]].every(([x, y]) =>
      el.contains(document.elementFromPoint(x, y))
    );
  });

async function expectArrowsBesideCards(page: Page, maxEndOverlap: number) {
  await scrollToMiddle(page);
  const startArrow = page.getByTestId("schedule-scroll-start");
  const endArrow = page.getByTestId("schedule-scroll-end");
  const [start, end, row, box, plus, find] = [
    await boxOf(startArrow),
    await boxOf(endArrow),
    await boxOf(page.locator(".schedule-scroll")), // cards are cut at its edges
    await boxOf(page.locator('[data-testid="roster-region"] > *').first()),
    await boxOf(page.getByTestId("schedule-add").locator("button")),
    await boxOf(page.getByTestId("find-schedule-button")),
  ];

  // start: off the cards, on the "+" button's axis, at least 8px under it
  expect(overlapX(start, row)).toBeLessThanOrEqual(0);
  expect(Math.abs(start.x + start.width / 2 - (plus.x + plus.width / 2))).toBeLessThanOrEqual(1);
  expect(start.y - (plus.y + plus.height)).toBeGreaterThanOrEqual(8);

  // end: in the box, 4px from its edge, over the cards only by what does not fit
  expect(end.x - box.x).toBeGreaterThanOrEqual(4 - 0.1);
  expect(box.x + box.width - (end.x + end.width)).toBeGreaterThanOrEqual(4 - 0.1);
  expect(overlapX(end, row)).toBeLessThanOrEqual(maxEndOverlap + 0.1);

  for (const arrow of [start, end]) {
    expect(arrow.y).toBeGreaterThanOrEqual(box.y);
    expect(arrow.y + arrow.height).toBeLessThanOrEqual(box.y + box.height);
    expect(intersects(arrow, plus)).toBe(false);
    expect(intersects(arrow, find)).toBe(false);
  }
  expect(await isOnTop(startArrow)).toBe(true);
  expect(await isOnTop(endArrow)).toBe(true);
}

for (const language of ["he", "en"] as const) {
  for (const view of ["post", "time"] as const) {
    test.describe(`${language}, by ${view}`, () => {
      for (const viewport of [{ width: 1440, height: 900 }, { width: 1100, height: 820 }]) {
        test(`${viewport.width}x${viewport.height}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await open(page, language, view);
          await expectArrowsBesideCards(page, 5);
        });
      }

      test("maximized roster", async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await open(page, language, view);
        await page.getByTestId("roster-maximize-toggle").click();
        await expect(page.getByTestId("staff-row")).toBeHidden(); // the borders have finished sliding
        await expectArrowsBesideCards(page, 5);
      });

      test("compact layout (short window)", async ({ page }) => {
        await page.setViewportSize({ width: 932, height: 430 });
        await open(page, language, view);
        await expect(page.locator('[data-layout="a"]')).toBeVisible();
        await expectArrowsBesideCards(page, 17);
      });
    });
  }
}

test("a very short row: the arrows keep clear of the '+' and of 'find a schedule'", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 530 });
  await open(page, "he", "post", "7d");
  await expectArrowsBesideCards(page, 5);
  const row = await boxOf(page.locator(".schedule-scroll"));
  const start = await boxOf(page.getByTestId("schedule-scroll-start"));
  expect(start.y + start.height / 2).toBeGreaterThan(row.y + row.height / 2 + 1);
});
