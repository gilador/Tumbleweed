import { test, expect, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// The qualifications pane at the end of the desktop staff row: open beside the availability view, or a
// strip; where "manage qualifications" leads; what keeps the focus.

const hours = ["08:00", "13:00"].map((value, i) => ({ id: `hour-${i + 1}`, value }));
const posts = [
  { id: "p1", value: "Bar", requirements: [{ qualificationId: "q-barista", level: "required" }] },
  { id: "p2", value: "Till" },
];
const grid = posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
const seed = {
  qualifications: [
    { id: "q-driver", name: "Driver" },
    { id: "q-barista", name: "Barista" },
  ],
  rosters: [
    {
      id: "r1",
      name: "",
      posts,
      hours,
      endTime: "18:00",
      assignments: posts.map(() => hours.map(() => null)),
      manuallyEditedSlots: {},
      scheduleMode: "24h",
      startDate: "2026-05-03",
      cachedWeeklyState: null,
    },
  ],
  activeRosterId: "r1",
  userShiftData: ["Emma", "James", "Olivia"].map((name, i) => ({
    user: { id: `u${i + 1}`, name, ...(i === 0 ? { qualificationIds: ["q-barista"] } : {}) },
    constraints: grid,
    constraintsByRoster: { r1: grid },
    totalAssignments: 0,
  })),
  hasInitialized: true,
  selectedShiftCount: 2,
};

async function open(page: Page, language = "en", stored: Record<string, string> = {}, state: object = seed) {
  await installInitScript(page);
  await page.addInitScript(
    ({ language, stored }) => {
      localStorage.setItem("tumbleweed-lang", language);
      localStorage.removeItem("ui.layoutVariant");
      for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
    },
    { language, stored }
  );
  await seedShiftState(page, state);
  await page.goto("/");
  await expect(page.getByTestId("staff-row")).toBeVisible();
}

const pane = (page: Page) => page.getByTestId("qualifications-pane");
const strip = (page: Page) => page.getByTestId("qualifications-strip");
const collapse = (page: Page) => page.getByTestId("qualifications-pane-collapse");
const dialog = (page: Page) => page.getByTestId("manage-qualifications");
const row = (page: Page, id: string) => page.getByTestId(`qualification-row-${id}`);
const chosen = (page: Page) => page.evaluate(() => localStorage.getItem("ui.qualificationsPane"));
const boxes = (page: Page) =>
  page.getByTestId("staff-row").evaluate((el) => Array.from(el.children, (c) => c.getBoundingClientRect().toJSON()));
const expectWidth = (page: Page, width: number) =>
  expect.poll(async () => (await pane(page).boundingBox())!.width).toBe(width);

test.use({ viewport: { width: 1440, height: 900 } });

for (const language of ["he", "en"]) {
  test(`${language}: after availability at the row's far edge; collapses, expands and keeps the focus`, async ({ page }) => {
    await open(page, language);
    await expectWidth(page, 252);
    const [staff, availability, last] = await boxes(page);
    const order = language === "he" ? [last, availability, staff] : [staff, availability, last];
    expect(order[0].right).toBeLessThan(order[1].left);
    expect(order[1].right).toBeLessThan(order[2].left);
    expect(last.height).toBe(staff.height);

    await collapse(page).click();
    await expect(strip(page)).toBeFocused();
    await expect(strip(page)).toHaveAttribute("aria-expanded", "false");
    // it slides: on the way it is neither
    const during = (await pane(page).boundingBox())!.width;
    expect(during).toBeGreaterThan(36);
    await expectWidth(page, 36);
    await expect(pane(page).locator("button")).toHaveCount(1);
    expect((await boxes(page))[1].width).toBe(availability.width + 216);
    expect(await chosen(page)).toBe("collapsed");

    await page.keyboard.press("Enter");
    await expect(collapse(page)).toBeFocused();
    await expectWidth(page, 252);
    expect(await chosen(page)).toBe("open");
  });
}

test("reduced motion: at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await collapse(page).click();
  expect((await pane(page).boundingBox())!.width).toBe(36);
});

test("a stored 'collapsed' starts as the strip", async ({ page }) => {
  await open(page, "en", { "ui.qualificationsPane": "collapsed" });
  await expect(strip(page)).toHaveAccessibleName("Show qualifications");
  await expectWidth(page, 36);
});

test("a page in the pane: Esc leaves the action, the page, and never the pane; a deleted one leaves the focus inside", async ({ page }) => {
  await open(page);
  await expect(row(page, "q-barista")).toHaveAccessibleDescription(/Staff:\s1 · Positions:\s1/);
  await row(page, "q-barista").click();
  await expect(page.getByTestId("qualification-back")).toBeFocused();
  await expect(pane(page).getByRole("heading", { name: "Barista" })).toBeVisible();
  await page.getByTestId("qualification-staff-u2").click();
  await expect(page.getByTestId("qualification-staff-u2")).toHaveAttribute("aria-checked", "true");

  await page.getByRole("button", { name: "Rename qualification: Barista" }).click();
  await page.keyboard.type("Bartender");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Rename qualification: Barista" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row(page, "q-barista")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(collapse(page)).toBeVisible();

  await row(page, "q-barista").click();
  await page.getByRole("button", { name: "Delete qualification: Barista" }).click();
  await page.getByTestId("qualification-delete-confirm").click();
  await expect(row(page, "q-barista")).toHaveCount(0);
  await expect(row(page, "q-driver")).toBeFocused();
});

test("Esc on a page does not also clear the staff selection", async ({ page }) => {
  await open(page);
  await page.getByTestId("staff-member").first().click();
  await expect(page.getByTestId("availability-placeholder")).toHaveCount(0);
  await row(page, "q-driver").click();
  await page.keyboard.press("Escape");
  await expect(row(page, "q-driver")).toBeFocused();
  await expect(page.getByTestId("availability-placeholder")).toHaveCount(0);
});

test("'manage qualifications' in a popover expands the pane and moves the focus there; no dialog", async ({ page }) => {
  await open(page, "en", { "ui.qualificationsPane": "collapsed" });
  await page.getByTestId("requirements-post-p1").click();
  await page.getByTestId("requirement-manage").click();
  await expect(row(page, "q-driver")).toBeFocused();
  await expectWidth(page, 252);
  await expect(dialog(page)).toHaveCount(0);
  // from a page it is back on the list
  await row(page, "q-barista").click();
  await page.getByTestId("requirements-post-p1").click();
  await page.getByTestId("requirement-manage").click();
  await expect(row(page, "q-driver")).toBeFocused();
});

test("with no qualifications the field takes the focus", async ({ page }) => {
  const bare = { ...seed, qualifications: [], userShiftData: [], rosters: [{ ...seed.rosters[0], posts: [{ id: "p2", value: "Till" }], assignments: [[null, null]] }] };
  await open(page, "en", { "ui.qualificationsPane": "collapsed" }, bare);
  await page.getByTestId("requirements-post-p2").click();
  await page.getByTestId("requirement-manage").click();
  await expect(pane(page).getByRole("textbox")).toBeFocused();
});

test("no room: the strip opens the dialog and keeps the choice; with room again it opens, never under the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  await open(page);
  await expectWidth(page, 36);
  await strip(page).click();
  await expect(dialog(page)).toBeVisible();
  expect(await chosen(page)).toBeNull();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dialog(page)).toBeVisible();
  await expectWidth(page, 36);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expectWidth(page, 252);
  await expect(collapse(page)).toBeFocused();
  // working in it while the window gets narrower
  await row(page, "q-driver").focus();
  await page.setViewportSize({ width: 1100, height: 820 });
  await expect(strip(page)).toBeFocused();
});

test("maximized roster: 'manage qualifications' opens the dialog, and the pane is back afterwards", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Maximise the roster" }).click();
  await expect(page.getByTestId("staff-row")).toBeHidden();
  await page.getByTestId("requirements-post-p1").click();
  await page.getByTestId("requirement-manage").click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("staff-row")).toBeVisible();
  await expectWidth(page, 252);
});

test("a narrow window: maximizing and restoring the roster never opens the pane on the way", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  await open(page);
  await expectWidth(page, 36);
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: number[] }).seen = [] as number[]);
    new ResizeObserver(([e]) => seen.push((e.target as HTMLElement).offsetWidth)).observe(
      document.querySelector('[data-testid="qualifications-pane"]')!
    );
  });
  await page.getByRole("button", { name: "Maximise the roster" }).click();
  await expect(page.getByTestId("staff-row")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-layout="c"][data-slide]')).toHaveCount(0);
  await expectWidth(page, 36);
  expect(Math.max(...(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)))).toBe(36);
});

test("the short window has no pane: its button opens the dialog", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("staff-manage-qualifications")).toHaveCount(0);
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByTestId("staff-manage-qualifications").click();
  await expect(dialog(page)).toBeVisible();
  await expect(pane(page)).toHaveCount(0);
});

const info = (page: Page) => page.getByTestId("qualifications-info");
const infoText = (page: Page) => page.getByTestId("qualifications-info-text");
/** Radix takes Esc a moment after the text is painted: quicker than a person, not than the test. */
const escapeInfo = async (page: Page) => {
  await expect(infoText(page)).toBeVisible();
  await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
};

test("info: hover and click show what a qualification is; Esc closes only that", async ({ page }) => {
  await open(page);
  await info(page).hover();
  await expect(infoText(page)).toContainText("A qualification is something teammates know");
  // away in steps: it closes on a move outside, after the one that left the button
  await page.mouse.move(700, 600, { steps: 10 });
  await expect(infoText(page)).toHaveCount(0);

  await info(page).click();
  await expect(infoText(page)).toBeVisible();
  await info(page).click();
  await expect(infoText(page)).toHaveCount(0);

  // with a teammate selected and the focus in the pane, Esc leaves both alone
  await page.getByTestId("staff-member").first().click();
  await info(page).click();
  await escapeInfo(page);
  await expect(infoText(page)).toHaveCount(0);
  await expect(page.getByTestId("availability-placeholder")).toHaveCount(0);
  await expect(collapse(page)).toBeVisible();
});

test("info in the dialog: it starts in the field, and Esc closes the text before the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  const bare = { ...seed, qualifications: [], userShiftData: [], rosters: [{ ...seed.rosters[0], posts: [{ id: "p2", value: "Till" }], assignments: [[null, null]] }] };
  await open(page, "en", {}, bare);
  await strip(page).click();
  await expect(dialog(page).getByRole("textbox")).toBeFocused();
  await expect(infoText(page)).toHaveCount(0);
  await info(page).click();
  await escapeInfo(page);
  await expect(infoText(page)).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});
