import { test, expect, Locator, Page } from "@playwright/test";
import { installInitScript, seedShiftState } from "./helpers";

// Qualifications on a small phone, in both directions: nothing scrolls sideways, long names stay in
// their rows, what a thumb presses is at least 44px, and the bottom sheets fit and close with "back".

const LONG = ["אחראי משמרת לילה וסופי ש", "Certified forklift driver"].map((name) => name.slice(0, 24));

const posts = [
  {
    id: "p1",
    value: "משלוחים",
    requirements: [
      { qualificationId: "q-driver", level: "required" },
      { qualificationId: "q-first-aid", level: "preferred" },
      { qualificationId: "q-long-he", level: "preferred" },
    ],
  },
  { id: "p2", value: "בר", requirements: [{ qualificationId: "q-barman", level: "required" }] },
  { id: "p3", value: "קופה" },
  { id: "p4", value: "Kitchen and dishwashing!", requirements: [{ qualificationId: "q-long-en", level: "required" }] },
];

function seed(scheduleMode: "24h" | "7d") {
  const times = ["08:00", "13:00"];
  const hours =
    scheduleMode === "7d"
      ? Array.from({ length: 7 }, (_, d) => times.map((time, h) => ({ id: `d${d}-h${h}`, value: `${d}·${time}` }))).flat()
      : times.map((value, i) => ({ id: `hour-${i + 1}`, value }));
  const grid = posts.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
  const people: [string, string[]][] = [
    ["דנה", ["q-driver", "q-lead"]],
    ["בן", ["q-barman"]],
    ["מאיה", []],
    ["Alexandria Montgomery-Hu", ["q-long-he", "q-long-en", "q-driver"]],
    ["אמה", ["q-first-aid"]],
    ["תום", []],
  ];
  return {
    qualifications: [
      { id: "q-driver", name: "נהג" },
      { id: "q-barman", name: "ברמן" },
      { id: "q-lead", name: "אחראי משמרת" },
      { id: "q-first-aid", name: "עזרה ראשונה" },
      { id: "q-long-he", name: LONG[0] },
      { id: "q-long-en", name: LONG[1] },
    ],
    rosters: [
      {
        id: "r1",
        name: "",
        posts,
        hours,
        assignments: posts.map(() => hours.map(() => null)),
        manuallyEditedSlots: {},
        customCellDisplayNames: {},
        scheduleMode,
        startTime: "08:00",
        endTime: "18:00",
        startDate: "2026-05-03",
        cachedWeeklyState: null,
      },
    ],
    activeRosterId: "r1",
    userShiftData: people.map(([name, qualificationIds], i) => ({
      user: { id: `u${i + 1}`, name, ...(qualificationIds.length ? { qualificationIds: [...qualificationIds].sort() } : {}) },
      constraints: grid,
      constraintsByRoster: { r1: grid },
      totalAssignments: 0,
    })),
    hasInitialized: true,
    selectedShiftCount: 2,
  };
}

/** The places in the phone's bar, after the assignments (0). */
const TAB = { posts: 1, staff: 2, qualifications: 3 };
const barItem = (page: Page, tab: keyof typeof TAB) => page.getByRole("navigation").getByRole("button").nth(TAB[tab]);

async function open(page: Page, language: string, tab: keyof typeof TAB, scheduleMode: "24h" | "7d" = "24h") {
  await installInitScript(page);
  await page.addInitScript((lang) => localStorage.setItem("tumbleweed-lang", lang), language);
  await seedShiftState(page, seed(scheduleMode));
  await page.goto("/");
  await barItem(page, tab).click();
}

const viewport = (page: Page) => page.viewportSize()!;

async function expectInWindow(page: Page, target: Locator) {
  for (const item of await target.all()) {
    const box = (await item.boundingBox())!;
    expect(box.width).toBeGreaterThan(0);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport(page).width);
  }
}

async function expectNoSidewaysScroll(page: Page) {
  const wide = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("body, body *"))
      .filter((el) => el.offsetParent !== null && el.getAttribute("role") !== "tablist")
      .filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className)
  );
  expect(wide).toEqual([]);
}

async function expectThumbSized(target: Locator) {
  for (const item of await target.all()) {
    const box = (await item.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
}

const dialog = (page: Page) => page.getByTestId("manage-qualifications");

/** Opens the team's list in the dialog and waits for its entrance to end. `door`: a button that opens it, or a post's
 * requirements, where "manage qualifications" does. */
async function openTeamList(page: Page, door: string) {
  await page.getByTestId(door).click();
  if (door.startsWith("post-requirements-")) {
    await page.getByRole("button", { name: /^(ניהול הסמכות|Manage qualifications)$/ }).click();
  }
  await expect(dialog(page)).toBeVisible();
  await dialog(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
}

const topOf = async (target: Locator) => (await target.boundingBox())!.y;

/** The sheet is at the bottom, inside the window, and covers the tab bar. */
async function expectSheetFits(page: Page) {
  const sheet = page.getByTestId("bottom-sheet");
  await expect(sheet).toBeVisible();
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = (await sheet.boundingBox())!;
  expect(box.y).toBeGreaterThan(0);
  expect(Math.round(box.y + box.height)).toBe(viewport(page).height);
  await expectInWindow(page, sheet.locator("button, input[type=search], [role=radiogroup]"));
  await expectThumbSized(sheet.locator("button"));
  await expectNoSidewaysScroll(page);
}

for (const language of ["he", "en"]) {
  test.describe(`${language}, desktop staff header`, () => {
    test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false });

    test("fits on one line, without a count, also while searching; no Qualifications button, the team's list is in its pane", async ({ page }) => {
      await installInitScript(page);
      await page.addInitScript((lang) => {
        localStorage.setItem("tumbleweed-lang", lang);
        localStorage.removeItem("ui.layoutVariant"); // the layout people get, not the old specs' one
      }, language);
      const state = seed("24h");
      const template = state.userShiftData[2];
      const staff = Array.from({ length: 14 }, (_, i) => ({ ...template, user: { id: `u${i + 1}`, name: `מאיה ${i + 1}` } }));
      await seedShiftState(page, { ...state, userShiftData: staff });
      await page.goto("/");

      const row = page.getByTestId("staff-controls-row");
      const expectOneLine = async () => {
        const box = (await row.boundingBox())!;
        for (const button of await row.locator("button").all()) {
          const at = (await button.boundingBox())!;
          expect(at.y).toBeLessThan(box.y + 5);
          expect(at.x).toBeGreaterThanOrEqual(box.x);
          expect(at.x + at.width).toBeLessThanOrEqual(box.x + box.width);
        }
      };
      await expect(row).not.toContainText(/\d/);
      await expectOneLine();
      await page.getByTestId("staff-search-toggle").click();
      await page.getByTestId("staff-search-input").fill("מאיה");
      await expect(row).not.toContainText(/\d/);
      await expectOneLine();
      await expect(row.locator("button")).toHaveCount(2); // search and "more"
      await expect(page.getByTestId("staff-manage-qualifications")).toHaveCount(0);
      await expect(page.getByTestId("qualifications-pane").getByTestId("qualification-row-q-driver")).toBeVisible();
    });

    test("a qualification's page: tick with the keyboard, rename, delete, Esc; the dialog's top stays put", async ({ page }) => {
      await installInitScript(page);
      await page.addInitScript((lang) => {
        localStorage.setItem("tumbleweed-lang", lang);
        localStorage.removeItem("ui.layoutVariant");
        localStorage.setItem("ui.assistantWidth", "480"); // no room for the pane: its strip opens the dialog
      }, language);
      await seedShiftState(page, seed("24h"));
      await page.goto("/");
      await openTeamList(page, "qualifications-strip");

      const row = page.getByTestId("qualification-row-q-barman");
      const back = page.getByTestId("qualification-back");
      const top = await topOf(dialog(page));
      await row.click();
      await expect(back).toBeFocused();
      await expect(page.getByRole("dialog", { name: "ברמן" })).toBeVisible();
      expect(await topOf(dialog(page))).toBe(top);

      const maya = page.getByTestId("qualification-staff-u3");
      await expect(maya).toHaveAttribute("aria-checked", "false");
      await maya.focus();
      await page.keyboard.press("Space");
      await expect(maya).toHaveAttribute("aria-checked", "true");
      await expect(maya).toBeFocused();

      const header = page.getByTestId("qualification-page-q-barman").locator("button");
      await header.nth(1).click(); // the pencil
      await page.keyboard.press("Escape");
      await expect(header.nth(1)).toBeFocused();
      await header.nth(1).click();
      await page.keyboard.type("מוזג");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: "מוזג" })).toBeVisible();
      await expect(header.nth(1)).toBeFocused();
      await header.nth(2).click(); // the trash
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("qualification-delete-q-barman")).toHaveCount(0);
      await expect(header.nth(2)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(row).toBeFocused();
      await expect(row).toContainText("2");
      expect(await topOf(dialog(page))).toBe(top);

      await row.click();
      await header.nth(2).click();
      await page.getByTestId("qualification-delete-confirm").click();
      await expect(row).toHaveCount(0);
      await expect(page.getByTestId("qualification-new-form")).toBeVisible();

      // closed from a page, it opens on the list again
      await page.getByTestId("qualification-row-q-driver").click();
      await dialog(page).locator("> button").click();
      await expect(dialog(page)).toHaveCount(0);
      await openTeamList(page, "qualifications-strip");
      await expect(page.getByTestId("qualification-row-q-driver")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    });

    test("a long team scrolls inside the page; the header, the search and 'done' stay in view", async ({ page }) => {
      await installInitScript(page);
      await page.addInitScript((lang) => {
        localStorage.setItem("tumbleweed-lang", lang);
        localStorage.removeItem("ui.layoutVariant");
        localStorage.setItem("ui.assistantWidth", "480"); // no room for the pane: its strip opens the dialog
      }, language);
      const state = seed("24h");
      const template = state.userShiftData[2];
      const staff = Array.from({ length: 40 }, (_, i) => ({ ...template, user: { id: `u${i + 1}`, name: `מאיה ${i + 1}` } }));
      await seedShiftState(page, { ...state, userShiftData: staff });
      await page.goto("/");
      await openTeamList(page, "qualifications-strip");
      await page.getByTestId("qualification-row-q-long-en").click();
      await page.getByTestId("qualification-staff-u40").scrollIntoViewIfNeeded();
      await page.getByTestId("qualification-staff-u40").click();
      for (const target of [
        page.getByTestId("qualification-back"),
        page.getByTestId("qualification-staff-search"),
        page.getByRole("button", { name: language === "he" ? "סיום" : "Done", exact: true }),
      ]) {
        await expect(target).toBeInViewport({ ratio: 1 });
      }
      expect(await dialog(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    });
  });
}

test.describe("with the on-screen keyboard", () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });

  // Headless browsers have no on-screen keyboard: this one covers 300px while a field has the focus.
  const KEYBOARD = 300;
  async function fakeKeyboard(page: Page) {
    await page.addInitScript((keyboard) => {
      const viewport = Object.assign(new EventTarget(), {
        scale: 1,
        offsetTop: 0,
        offsetLeft: 0,
        pageTop: 0,
        pageLeft: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      });
      Object.defineProperty(window, "visualViewport", { value: viewport });
      const show = (up: boolean) => {
        viewport.height = window.innerHeight - (up ? keyboard : 0);
        viewport.dispatchEvent(new Event("resize"));
      };
      document.addEventListener("focusin", (e) => show(e.target instanceof HTMLInputElement && e.target.type !== "radio"));
      document.addEventListener("focusout", () => show(false));
    }, KEYBOARD);
  }

  async function expectAboveKeyboard(target: Locator) {
    await expect
      .poll(async () => {
        const box = (await target.boundingBox())!;
        return box.y >= 0 && box.y + box.height <= 740 - KEYBOARD;
      })
      .toBe(true);
  }

  test("the picker and its rows stay above it", async ({ page }) => {
    await fakeKeyboard(page);
    await open(page, "he", "staff");
    await page.locator('[data-staff-row-id="u3"] button').first().click();
    await page.getByTestId("person-qualification-add").click();
    await page.getByTestId("bottom-sheet").locator("input").fill("ברמן");
    for (const id of ["bottom-sheet", "qualification-option-q-barman"]) await expectAboveKeyboard(page.getByTestId(id));
  });

  test("the new qualification's field stays above it", async ({ page }) => {
    await fakeKeyboard(page);
    await open(page, "he", "posts");
    await page.getByTestId("post-requirements-p1").click();
    await page.getByTestId("requirement-new").click();
    await expectAboveKeyboard(page.getByTestId("bottom-sheet"));
    const field = page.getByTestId("qualification-new-form").locator("input");
    await expectAboveKeyboard(field);
    // in the scrolled part, not under the "close" button
    await expect
      .poll(async () => {
        const input = (await field.boundingBox())!;
        return input.y + input.height <= (await page.getByTestId("bottom-sheet-close").boundingBox())!.y;
      })
      .toBe(true);
  });
});

for (const language of ["he", "en"]) {
  for (const size of [
    { width: 360, height: 740 },
    { width: 412, height: 915 },
  ]) {
    test.describe(`${language}, ${size.width}x${size.height}`, () => {
      test.use({ viewport: size, hasTouch: true, isMobile: true });

      test("staff rows: tags fit beside the row's buttons", async ({ page }) => {
        await open(page, language, "staff");
        await expect(page.getByTestId("qualification-tags")).toHaveCount(4);
        await expectInWindow(page, page.locator('[data-testid="qualification-tag"], [data-testid="staff-row-more"]'));
        await expect(page.getByTestId("staff-manage-qualifications")).toHaveCount(0); // it is a tab
        for (const tool of [page.getByTestId("staff-sort"), page.getByTestId("staff-clear")]) {
          await expectThumbSized(tool);
          await expectInWindow(page, tool);
        }
        await expectNoSidewaysScroll(page);
        const height = async (id: string) => (await page.locator(`[data-staff-row-id="${id}"]`).boundingBox())!.height;
        expect(await height("u3")).toBe(54); // no qualifications: the row's 52px and its border, as before
        expect(await height("u1")).toBeLessThanOrEqual(62);
      });

      test("the person's screen: parts, the locked card, the sheet and the back button", async ({ page }) => {
        await open(page, language, "staff");
        await page.locator('[data-staff-row-id="u1"] button').first().click();
        await expect(page.getByRole("heading", { level: 1, name: "דנה", exact: true })).toBeVisible();
        await expectNoSidewaysScroll(page);

        const locked = page.getByTestId("availability-post-locked");
        await expect(locked).toHaveCount(2);
        await expect(locked.first()).toContainText("ברמן");
        await expectInWindow(page, locked);

        await page.getByTestId("person-qualification-add").click();
        await expectSheetFits(page);
        await page.getByTestId("qualification-new").click();
        await expectSheetFits(page);
        await page.getByTestId("qualification-new-form").locator("input").press("Escape");
        await expect(page.getByTestId("qualification-new")).toBeFocused();
        await page.getByTestId("qualification-option-q-barman").click();
        await page.goBack();
        await expect(page.getByTestId("bottom-sheet")).toHaveCount(0);
        await expect(locked).toHaveCount(1); // the bar opened; still on the person's screen
      });

      test("the team's list in the dialog, from a post's requirements: a page per qualification, ticks, and the back button", async ({ page }) => {
        await open(page, language, "posts");
        const door = "post-requirements-p3";
        const before = await page.evaluate(() => history.length);
        await openTeamList(page, door);
        const top = await topOf(dialog(page));
        const rows = page.locator('[data-testid^="qualification-row-"]');
        await expect(rows).toHaveCount(6);
        await expectThumbSized(rows);
        await expectInWindow(page, rows);
        await expectNoSidewaysScroll(page);

        await page.getByTestId("qualification-row-q-long-en").click();
        const shown = page.getByTestId("qualification-page-q-long-en");
        await expect(shown).toBeVisible();
        await expect(page.getByTestId("qualification-back")).toBeFocused(); // so no keyboard
        expect(await topOf(dialog(page))).toBe(top);
        const staff = page.locator('button[data-testid^="qualification-staff-"]');
        await expect(staff).toHaveCount(6);
        await expect(staff.first()).toContainText("Alexandria Montgomery-Hu");
        await expectThumbSized(staff);
        await expectThumbSized(shown.locator("button[aria-label]"));
        await expectInWindow(page, shown.locator("button, input"));
        await expectNoSidewaysScroll(page);
        // the check boxes and the pictures are in columns
        for (const part of [0, 1]) {
          const at = await staff.evaluateAll((els, i) => els.map((el) => el.children[i].getBoundingClientRect().x), part);
          expect(new Set(at).size).toBe(1);
        }
        // the trash is clear of the dialog's X
        const x = (await dialog(page).locator("> button").boundingBox())!;
        const trash = (await shown.locator("button[aria-label]").last().boundingBox())!;
        expect(language === "he" ? trash.x - (x.x + x.width) : x.x - (trash.x + trash.width)).toBeGreaterThanOrEqual(12);

        await page.getByTestId("qualification-staff-u3").tap();
        await expect(page.getByTestId("qualification-staff-u3")).toHaveAttribute("aria-checked", "true");
        await page.goBack();
        await expect(shown).toHaveCount(0);
        await expect(page.getByTestId("qualification-row-q-long-en")).toBeFocused();
        await expect(page.getByTestId("qualification-row-q-long-en")).toContainText("2");
        await page.goBack();
        await expect(dialog(page)).toHaveCount(0);
        await expect(page.getByTestId(door)).toBeVisible();

        // closed from a page with the X: both history entries are gone, and it opens on the list again
        await openTeamList(page, door);
        await page.getByTestId("qualification-row-q-driver").click();
        await dialog(page).locator("> button").click();
        await expect(dialog(page)).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => history.state?.__backToClose ?? null)).toBeNull();
        expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(before + 2);
        await openTeamList(page, door);
        await expect(rows).toHaveCount(6);
      });

      test("weekly: the days stay in view while the posts scroll", async ({ page }) => {
        await open(page, language, "staff", "7d");
        await page.locator('[data-staff-row-id="u4"] button').first().click();
        await expectNoSidewaysScroll(page);
        await page.getByRole("button", { name: /^Kitchen and dishwashing!/ }).scrollIntoViewIfNeeded();
        await expect(page.getByRole("tablist")).toBeInViewport();
        await expectInWindow(page, page.getByTestId("qualification-tag").locator("visible=true"));
      });

      test("posts: chips wrap in their row; the sheet edits and closes with back", async ({ page }) => {
        await open(page, language, "posts");
        const line = page.locator('[data-testid^="post-requirements-"]');
        await expect(line).toHaveCount(4);
        await expectThumbSized(line);
        await expectInWindow(page, page.locator('[data-testid="requirement-chip"]'));
        await expectNoSidewaysScroll(page);

        await page.getByTestId("post-requirements-p3").click();
        await expectSheetFits(page);
        await expectThumbSized(page.getByTestId("level-switch"));
        await page.getByTestId("requirement-row-q-driver").locator("label").last().click();
        await page.goBack();
        await expect(page.getByTestId("bottom-sheet")).toHaveCount(0);
        await expect(page.getByTestId("post-requirements-p3")).toContainText("נהג");
      });
    });
  }
}

for (const language of ["he", "en"]) {
  const he = language === "he";

  test.describe(`${language}, the qualifications tab`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const rows = (page: Page) => page.locator('[data-testid^="qualification-row-"]');
    const historyMark = (page: Page) => page.evaluate(() => history.state?.__backToClose ?? null);

    test("last of the four in the bar, without the assistant; add, open a page, tick a person, and back to the list", async ({ page }) => {
      await open(page, language, "staff");
      const items = page.getByRole("navigation").getByRole("button");
      await expect(items).toHaveCount(4);
      await expect(page.getByRole("navigation").getByTestId("tab-assistant")).toHaveCount(0);
      await expect(page.getByTestId("tab-assistant")).toBeVisible(); // the strip above the bar
      await expect(items.nth(3)).toHaveText(he ? "הסמכות" : "Qualifications");
      await expect(page.getByTestId("staff-manage-qualifications")).toHaveCount(0);

      const before = await page.evaluate(() => history.length);
      await items.nth(3).tap();
      await expect(page.getByRole("heading", { level: 1, name: he ? "הסמכות" : "Qualifications" })).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
      expect(await page.evaluate(() => history.length)).toBe(before);
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT"); // so no keyboard
      await expect(rows(page)).toHaveCount(6);
      await expectThumbSized(rows(page));
      await expectThumbSized(page.getByTestId("qualification-new-form").locator("input, button"));
      await expectInWindow(page, rows(page));
      await expectNoSidewaysScroll(page);

      await page.getByTestId("qualification-new-form").locator("input").fill("Barista");
      await page.getByTestId("qualification-new-form").locator("button").tap();
      await expect(rows(page)).toHaveCount(7);
      await rows(page).filter({ hasText: "Barista" }).tap();

      await expect(page.getByRole("heading", { level: 1, name: "Barista" })).toBeVisible();
      await expect(page.getByTestId("qualification-new-form")).toHaveCount(0);
      const shown = page.getByTestId("qualifications-tab");
      await expectThumbSized(shown.locator("button"));
      await expectInWindow(page, shown.locator("button, input"));
      await expectNoSidewaysScroll(page);
      const maya = page.getByTestId("qualification-staff-u3");
      await maya.tap();
      await expect(maya).toHaveAttribute("aria-checked", "true");

      await page.goBack();
      await expect(rows(page)).toHaveCount(7);
      await expect(rows(page).filter({ hasText: "Barista" })).toContainText(he ? "אנשי צוות: 1" : "Staff:\u00a01");
      await expect(items).toHaveCount(4);
      expect(await historyMark(page)).toBeNull();
    });

    test("another tab leaves the page: no history entry stays, and the tab opens on the list again", async ({ page }) => {
      await open(page, language, "qualifications");
      await page.getByTestId("qualification-row-q-driver").tap();
      await expect(page.getByTestId("qualification-page-q-driver")).toBeVisible();
      expect(await historyMark(page)).not.toBeNull();
      await barItem(page, "staff").tap();
      await expect(page.getByTestId("staff-search-input")).toBeVisible();
      await expect.poll(() => historyMark(page)).toBeNull();
      await barItem(page, "qualifications").tap();
      await expect(rows(page)).toHaveCount(6);
    });

    test("a long list scrolls under the title and the add field", async ({ page }) => {
      await installInitScript(page);
      await page.addInitScript((lang) => localStorage.setItem("tumbleweed-lang", lang), language);
      const many = Array.from({ length: 40 }, (_, i) => ({ id: `q${i + 1}`, name: `Skill ${i + 1}` }));
      await seedShiftState(page, { ...seed("24h"), qualifications: many });
      await page.goto("/");
      await barItem(page, "qualifications").tap();
      await page.getByTestId("qualification-row-q40").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("qualification-row-q40")).toBeInViewport({ ratio: 1 });
      await expect(page.getByTestId("qualification-new-form")).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 });
    });

    for (const width of [320, 360]) {
      test(`the four labels are whole and apart at ${width}px, whichever tab is active`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await open(page, language, "staff");
        for (const active of [0, 1, 2, 3]) {
          const items = page.getByRole("navigation").getByRole("button");
          await items.nth(active).tap();
          const labels = await items.evaluateAll((els) =>
            els.map((el) => {
              const label = el.querySelector<HTMLElement>(".truncate")!;
              const range = document.createRange();
              range.selectNodeContents(label);
              const { left, right, height } = range.getBoundingClientRect();
              return { left, right, height, cut: label.scrollWidth > label.clientWidth };
            })
          );
          expect(labels.map((l) => l.cut)).toEqual([false, false, false, false]);
          for (const l of labels) expect(l.height).toBeLessThan(20); // one line
          const across = [...labels].sort((a, b) => a.left - b.left);
          expect(across[0].left).toBeGreaterThanOrEqual(0);
          expect(across[3].right).toBeLessThanOrEqual(width);
          across.slice(1).forEach((l, i) => expect(l.left - across[i].right).toBeGreaterThanOrEqual(4));
        }
      });
    }
  });
}
