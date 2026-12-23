import { test, expect, Locator, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// The requirements button next to a post's name, on desktop: always visible, the same width in every
// row, never pushing the assigned person; it opens the popover and gets the focus back.

const LONG = { he: "אחראי משמרת לילה וסופי שבוע ארוכים", en: "Night and long weekend shift supervisor" };

function seed(language: "he" | "en", scheduleMode: "24h" | "7d") {
  const names = ["משלוחים", "Bar", LONG[language], "מטבח", "Hosting", "קופה", "Dishwashing", "מלצרים", "ניקיון"];
  const posts = names.map((value, i) => ({
    id: `p${i}`,
    value,
    ...(i === 0 ? { requirements: [{ qualificationId: "q1", level: "required" }] } : {}),
    ...(i === 2
      ? { requirements: [{ qualificationId: "q1", level: "required" }, { qualificationId: "q2", level: "preferred" }] }
      : {}),
  }));
  const times = ["06:00", "10:00", "14:00", "18:00"];
  const hours =
    scheduleMode === "7d"
      ? Array.from({ length: 7 }, (_, d) => times.map((time, h) => ({ id: `d${d}-h${h}`, value: `${d}·${time}` }))).flat()
      : times.map((value, i) => ({ id: `hour-${i + 1}`, value }));
  const grid = posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
  return {
    qualifications: [
      { id: "q1", name: "נהג" },
      { id: "q2", name: "First aid" },
    ],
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

async function open(page: Page, language: "he" | "en", scheduleMode: "24h" | "7d" = "24h") {
  await installInitScript(page);
  await page.addInitScript((lang) => {
    localStorage.setItem("tumbleweed-lang", lang);
    localStorage.removeItem("ui.layoutVariant"); // the layout people get, not the old specs' one
  }, language);
  await seedShiftState(page, seed(language, scheduleMode));
  await page.goto("/");
}

const boxOf = async (target: Locator) => (await target.boundingBox())!;
const button = (scope: Page | Locator, postId: string) => scope.getByTestId(`requirements-post-${postId}`);

async function expectInside(inner: Locator, outer: Locator) {
  const [a, b] = [await boxOf(inner), await boxOf(outer)];
  expect(a.width).toBeGreaterThan(0);
  expect(a.x).toBeGreaterThanOrEqual(b.x - 0.5);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
}

async function expectOpensAndReturnsFocus(page: Page, target: Locator) {
  await target.focus();
  for (const key of ["Enter", "Space"]) {
    await page.keyboard.press(key);
    await expect(page.getByTestId("requirements-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("requirements-popover")).toHaveCount(0);
    await expect(target).toBeFocused();
  }
}

for (const language of ["he", "en"] as const) {
  test.describe(`${language}, desktop`, () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test("time view: one slot width, aligned people, the long name gives way", async ({ page }) => {
      await open(page, language);
      // position view is the default; this test is about the time view
      await page.locator('[data-group="time"]').click();
      const card = page.locator(".m-shift-block").first();
      const rows = card.locator(".row[data-post-id]");
      await expect(rows).toHaveCount(9);
      const people = new Set<number>();
      const heights: number[] = [];
      for (const row of await rows.all()) {
        const control = row.locator('[data-testid^="requirements-post-"]');
        await expect(control).toHaveCSS("opacity", "1");
        const [slot, name, who, whole] = [
          await boxOf(control),
          await boxOf(row.locator(".pos-name")),
          await boxOf(row.locator(".who")),
          await boxOf(row),
        ];
        expect(slot.width).toBe(28);
        expect(name.width).toBeGreaterThan(20);
        const rtl = language === "he";
        people.add(Math.round(rtl ? who.x + who.width : who.x));
        // name, then the button, then the person
        if (rtl) {
          expect(slot.x + slot.width).toBeLessThanOrEqual(name.x + 0.5);
          expect(who.x + who.width).toBeLessThanOrEqual(slot.x + 0.5);
        } else {
          expect(name.x + name.width).toBeLessThanOrEqual(slot.x + 0.5);
          expect(slot.x + slot.width).toBeLessThanOrEqual(who.x + 0.5);
        }
        heights.push(whole.height);
      }
      expect(people.size).toBe(1);
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(2);

      await expectOpensAndReturnsFocus(page, button(card, "p1"));
    });

    test("position view: visible without hovering; adding the first requirement keeps the popover in place", async ({ page }) => {
      await open(page, language);
      await page.locator('[data-group="post"]').click();
      const head = (id: string) => page.locator(`.post-head[data-post-id="${id}"]`);
      await page.mouse.move(2, 2);
      await expect(button(page, "p1")).toHaveCSS("opacity", "1");
      for (const id of ["p0", "p1", "p2"]) {
        await head(id).scrollIntoViewIfNeeded();
        await expectInside(button(page, id), head(id));
      }

      await button(page, "p1").click();
      const popover = page.getByTestId("requirements-popover");
      const before = await boxOf(popover);
      await popover.getByTestId("requirement-row-q1").locator("label").last().click();
      await expect(button(page, "p1")).toContainText("נהג");
      const after = await boxOf(popover);
      expect([after.x, after.y]).toEqual([before.x, before.y]);
      await page.keyboard.press("Escape");
      await expect(button(page, "p1")).toBeFocused();
    });

    test("week grid: fits its column, keeps the rows' height and opens the popover", async ({ page }) => {
      await open(page, language, "7d");
      await page.getByRole("button", { name: language === "he" ? "שבועי" : "Weekly", exact: true }).click();
      const names = page.locator("[data-weekly-post-row]");
      await expect(names).toHaveCount(9);
      for (const cell of await names.all()) {
        await expectInside(cell.locator("button"), cell);
        expect((await boxOf(cell.locator("button"))).width).toBe(28);
        expect((await boxOf(cell)).height).toBe(32);
        expect((await boxOf(cell.locator("span").first())).width).toBeGreaterThan(15);
      }
      await expectOpensAndReturnsFocus(page, button(page, "p0"));
      await expect(page.locator('[data-testid^="cell-"].ring-2')).toHaveCount(0);
    });
  });
}
