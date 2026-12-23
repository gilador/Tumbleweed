import { test, expect, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// The assistant's strip above the phone's tab bar: it covers nothing and is covered by nothing on any tab,
// and the drawer opens from it and closes back into it, by a tap and by a finger's pull.

const posts = Array.from({ length: 14 }, (_, i) => ({ id: `p${i + 1}`, value: `עמדה ${i + 1}` }));
const hours = [{ id: "hour-1", value: "08:00" }, { id: "hour-2", value: "13:00" }];
const grid = posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
// every list is longer than the screen
const state = {
  qualifications: Array.from({ length: 20 }, (_, i) => ({ id: `q${i + 1}`, name: `הסמכה ${i + 1}` })),
  rosters: [
    {
      id: "r1",
      name: "",
      posts,
      hours,
      assignments: posts.map((_, p) => hours.map((_, h) => `u${p * 2 + h + 1}`)),
      manuallyEditedSlots: {},
      customCellDisplayNames: {},
      scheduleMode: "24h",
      startTime: "08:00",
      endTime: "18:00",
      startDate: "2026-05-03",
      cachedWeeklyState: null,
    },
  ],
  activeRosterId: "r1",
  userShiftData: Array.from({ length: 28 }, (_, i) => ({
    user: { id: `u${i + 1}`, name: `מאיה ${i + 1}` },
    constraints: grid,
    constraintsByRoster: { r1: grid },
    totalAssignments: 0,
  })),
  hasInitialized: true,
  selectedShiftCount: 2,
};

const TABS = ["assignments", "posts", "staff", "qualifications"];
const bar = (page: Page) => page.getByRole("navigation");
const strip = (page: Page) => page.getByTestId("tab-assistant");
const drawer = (page: Page) => page.getByTestId("assistant-drawer");

async function open(page: Page, language: string) {
  await installInitScript(page);
  await page.addInitScript((lang) => localStorage.setItem("tumbleweed-lang", lang), language);
  await seedShiftState(page, state);
  await page.goto("/");
  await expect(strip(page)).toBeVisible();
}

const settled = (page: Page) =>
  drawer(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));

async function openByTap(page: Page) {
  await strip(page).tap();
  await expect(drawer(page)).toBeVisible();
  await settled(page);
}

/** A finger on the screen, moved in small steps; `hold` waits before letting go, so it is no flick; `flick` does not. */
async function finger(page: Page, from: { x: number; y: number }) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: from.x, y }] });
  let y = from.y;
  await send("touchStart", y);
  return {
    async move(by: number, steps = 6) {
      for (let i = 0; i < steps; i++) await send("touchMove", (y += by / steps));
    },
    hold: () => page.waitForTimeout(200),
    up: () => send("touchEnd"),
    // sent without waiting for the page in between, as a real finger does not
    flick: (by: number) => Promise.all([send("touchMove", y + by / 2), send("touchMove", y + by), send("touchEnd")]),
  };
}

async function middleOf(page: Page, testId: string) {
  const box = (await page.getByTestId(testId).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
const topOf = async (page: Page) => (await drawer(page).boundingBox())!.y;
/** The browser delivers a finger's moves once a frame, so the sheet is there a moment later. */
const expectTop = (page: Page, top: number) =>
  expect.poll(async () => Math.abs((await topOf(page)) - top)).toBeLessThanOrEqual(1);

for (const language of ["he", "en"]) {
  test.describe(`${language}, the assistant's strip`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("sits on the bar on every tab; the last row and the round buttons end above it", async ({ page }) => {
      await open(page, language);
      for (const [i, tab] of TABS.entries()) {
        await bar(page).getByRole("button").nth(i).tap();
        const at = (await strip(page).boundingBox())!;
        expect(at.x).toBe(0);
        expect(at.width).toBe(390);
        expect(at.height).toBeLessThanOrEqual(44);
        expect(at.y + at.height).toBeCloseTo((await bar(page).boundingBox())!.y, 0);

        // scrolled to its end, whatever the list ends with is above the strip
        const low = await page.evaluate(() => {
          const stripTop = document.querySelector('[data-testid="tab-assistant"]')!.getBoundingClientRect().top;
          const scrolled = Array.from(document.querySelectorAll<HTMLElement>("body *")).filter(
            (el) => el.offsetParent !== null && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1
          );
          for (const el of scrolled) el.scrollTop = el.scrollHeight;
          return {
            lists: scrolled.map((el) => el.getBoundingClientRect().bottom - stripTop),
            floating: Array.from(document.querySelectorAll<HTMLElement>("button"))
              .filter((el) => getComputedStyle(el).position === "fixed")
              .map((el) => stripTop - el.getBoundingClientRect().bottom),
          };
        });
        expect(low.lists.length, tab).toBeGreaterThan(0);
        for (const below of low.lists) expect(below, tab).toBeLessThanOrEqual(0.5);
        expect(low.floating, tab).toHaveLength(tab === "qualifications" ? 0 : 1);
        for (const gap of low.floating) expect(gap, tab).toBeGreaterThanOrEqual(8);
      }
    });

    test("a toast is above it, and it goes away with the bar", async ({ page }) => {
      await open(page, language);
      await bar(page).getByRole("button").nth(1).tap();
      await page.getByTestId("posts-add-fab").tap();
      const toast = page.getByRole("status").first();
      await expect(toast).toBeVisible();
      await expect
        .poll(async () => (await strip(page).boundingBox())!.y - ((await toast.boundingBox())!.y + (await toast.boundingBox())!.height))
        .toBeGreaterThanOrEqual(8);

      // a person's screen has no bar
      await bar(page).getByRole("button").nth(2).tap();
      await page.locator('[data-staff-row-id="u1"] button').first().tap();
      await expect(bar(page)).toHaveCount(0);
      await expect(strip(page)).toHaveCount(0);
      await page.goBack();
      await expect(strip(page)).toBeVisible();

      // choosing several people puts another bar in its place
      await page.locator('[data-staff-row-id="u2"]').getByTestId("staff-row-more").tap();
      await page.getByTestId("edit-staff-delete").tap();
      await expect(bar(page)).toHaveCount(0);
      await expect(strip(page)).toHaveCount(0);
    });

    test("a tap opens the drawer; the close button, the backdrop and back close it, and the focus returns", async ({ page }) => {
      await open(page, language);
      await expect(strip(page)).toHaveAttribute("aria-expanded", "false");
      for (const close of [
        () => page.getByTestId("assistant-drawer-close").tap(),
        () => page.getByTestId("assistant-drawer-backdrop").tap({ position: { x: 195, y: 20 } }),
        () => page.goBack(),
      ]) {
        await openByTap(page);
        await expect(strip(page)).toHaveAttribute("aria-expanded", "true");
        await close();
        await expect(drawer(page)).toBeHidden();
        await expect(strip(page)).toBeFocused();
        await expect(strip(page)).toHaveAttribute("aria-expanded", "false");
      }
    });

    test("pulled up, the drawer rises with the finger and opens; let go early, it goes back", async ({ page }) => {
      await open(page, language);
      const start = await middleOf(page, "tab-assistant");
      const stripTop = (await strip(page).boundingBox())!.y;

      const short = await finger(page, start);
      await short.move(-40);
      await expect(drawer(page)).toBeVisible();
      await expectTop(page, stripTop - 40);
      await short.hold();
      await short.up();
      await expect(drawer(page)).toBeHidden();
      await expect(strip(page)).toHaveAttribute("aria-expanded", "false");

      const long = await finger(page, start);
      await long.move(-300);
      await expectTop(page, stripTop - 300);
      await long.hold();
      await long.up();
      await expect(strip(page)).toHaveAttribute("aria-expanded", "true");
      await expectTop(page, 844 * 0.15);
      await expect(page.getByTestId("chat-input")).toBeFocused();
      await page.goBack();
      await expect(drawer(page)).toBeHidden();

      // a quick flick is enough
      const flick = await finger(page, start);
      await flick.flick(-50);
      await expect(strip(page)).toHaveAttribute("aria-expanded", "true");
      await expectTop(page, 844 * 0.15);
    });

    test("pulled down by its header the drawer closes; a little, or from the messages, it stays", async ({ page }) => {
      await open(page, language);
      await openByTap(page);
      const top = await topOf(page);
      const header = await middleOf(page, "assistant-drawer-header");

      const little = await finger(page, header);
      await little.move(100);
      await expectTop(page, top + 100);
      await little.hold();
      await little.up();
      await expectTop(page, top);
      await expect(strip(page)).toHaveAttribute("aria-expanded", "true");

      for (const testId of ["chat-panel", "chat-input"]) {
        const inside = await finger(page, await middleOf(page, testId));
        await inside.move(testId === "chat-input" ? -300 : 300);
        expect(await topOf(page)).toBeCloseTo(top, 0);
        await inside.up();
        await expect(strip(page)).toHaveAttribute("aria-expanded", "true");
      }

      const far = await finger(page, header);
      await far.move(300);
      await far.hold();
      await far.up();
      await expect(drawer(page)).toBeHidden();
      await expect(strip(page)).toBeFocused();

      // the next tap opens it whole, and its close button works at once
      await openByTap(page);
      expect(await topOf(page)).toBeCloseTo(top, 0);
      await page.getByTestId("assistant-drawer-close").tap();
      await expect(drawer(page)).toBeHidden();
    });

    test("with reduced motion it still follows the finger, and settles at once", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await open(page, language);
      const up = await finger(page, await middleOf(page, "tab-assistant"));
      await up.move(-200);
      await up.hold();
      await up.up();
      await expect(strip(page)).toHaveAttribute("aria-expanded", "true");
      expect(await drawer(page).evaluate((el) => [el.style.transform, el.getAnimations().length])).toEqual(["", 0]);
      const down = await finger(page, await middleOf(page, "assistant-drawer-header"));
      await down.move(300);
      await down.hold();
      await down.up();
      await expect(drawer(page)).toBeHidden();
    });
  });
}
