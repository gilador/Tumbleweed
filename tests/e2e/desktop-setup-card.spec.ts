import { test, expect, Page } from "@playwright/test";
import { LOCAL_STORAGE_KEY } from "../../src/lib/localStorageUtils";

// The desktop getting-started card: under the assistant's title, above its messages.

const STEPS = ["posts", "staff", "qualifications", "assign"];
const SIZES = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 1100, height: 820 },
];

const card = (page: Page) => page.getByTestId("setup-checklist");
const nameField = (page: Page) => page.getByTestId("qualification-new-form").locator("input");
const states = (page: Page) =>
  Promise.all(STEPS.map((id) => page.getByTestId(`setup-step-${id}`).getAttribute("data-state")));

/** A fresh app: it starts with sample posts and staff. Storage is set on the first load only, so a reload is a real one. */
async function open(page: Page, language: string, stored: Record<string, string> = {}) {
  await page.addInitScript(
    ({ language, stored }) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.clear();
      localStorage.setItem("tumbleweed-lang", language);
      localStorage.setItem("tumbleweed-drive-connect-dismissed", "true");
      for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value);
    },
    { language, stored }
  );
  await page.goto("/");
  await expect(card(page)).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeVisible();
}

/** The page and the card do not scroll sideways, and the card stays between its host's edges. */
const expectNoOverflow = async (page: Page) => {
  const { over, outside } = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="setup-checklist"]')!;
    const box = el.getBoundingClientRect();
    const host = el.parentElement!.getBoundingClientRect();
    return {
      over: [document.documentElement, el, el.parentElement!].map((e) => e.scrollWidth - e.clientWidth),
      outside: Math.max(host.left - box.left, box.right - host.right),
    };
  });
  expect(Math.max(...over)).toBeLessThanOrEqual(0);
  expect(outside).toBeLessThanOrEqual(0.5);
};

for (const language of ["he", "en"]) {
  for (const viewport of SIZES) {
    test.describe(`${language} ${viewport.width}px`, () => {
      test.use({ viewport });

      test("shown on a fresh start, under the title, without overflow; no trial switch", async ({ page }) => {
        await open(page, language);
        expect(await states(page)).toEqual(["done", "done", "current", "todo"]);
        await expectNoOverflow(page);
        const box = (await card(page).boundingBox())!;
        const panel = (await page.getByTestId("chat-panel").boundingBox())!;
        const title = (await page.getByTestId("chat-panel").locator("h2").first().boundingBox())!;
        const form = (await page.getByTestId("chat-panel").locator("form").boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(title.y + title.height);
        expect(box.y + box.height).toBeLessThan(form.y);
        expect(form.y + form.height).toBeLessThanOrEqual(panel.y + panel.height);
        // edge to edge with the panel's content
        expect(box.x).toBeCloseTo(form.x, 1);
        expect(box.width).toBeCloseTo(form.width, 1);
        await expect(page.locator('[data-testid^="setup-placement-"]')).toHaveCount(0);
      });

      test("the keyboard goes from the title to the card's buttons, the assistant's Yes and No and the message field", async ({ page }) => {
        await open(page, language);
        await expect(page.getByTestId("chat-model-consent")).toBeVisible();
        await page.getByTestId("chat-model-icon").focus();
        for (const id of ["setup-next", "setup-skip", "chat-model-consent", "chat-model-decline", "chat-input"]) {
          await page.keyboard.press("Tab");
          await expect(page.getByTestId(id)).toBeFocused();
        }
      });

      test("add qualifications: the focus is in the name field; adding one ticks the step", async ({ page }) => {
        await open(page, language, { "ui.qualificationsPane": "collapsed" });
        await page.getByTestId("setup-next").click();
        await expect(nameField(page)).toBeFocused();
        // no room for the pane at 1100px: the dialog takes it
        await expect(page.getByTestId("manage-qualifications")).toHaveCount(viewport.width === 1100 ? 1 : 0);
        await page.keyboard.type("Barista");
        await page.keyboard.press("Enter");
        expect(await states(page)).toEqual(["done", "done", "done", "current"]);
      });

      test("skip: the step is skipped, also after a reload", async ({ page }) => {
        await open(page, language);
        await page.getByTestId("setup-skip").click();
        await expect(card(page)).toBeFocused();
        const expectSkipped = async () => {
          await expect(card(page)).toBeVisible();
          expect(await states(page)).toEqual(["done", "done", "skipped", "current"]);
          await expect(page.getByTestId("setup-next")).toHaveCount(0);
          await expect(page.getByTestId("setup-hint")).toContainText(
            `"${(await page.getByTestId("find-schedule-button").innerText()).trim()}"`
          );
        };
        await expectSkipped();
        await expectNoOverflow(page);
        await page.reload();
        await expectSkipped();
      });

      test("gone after the first roster, also after a reload; the chat stays the same one", async ({ page }) => {
        await open(page, language);
        await page.getByTestId("chat-input").fill("draft");
        await page.getByTestId("find-schedule-button").click();
        await expect(card(page)).toHaveCount(0, { timeout: 30000 });
        await expect(page.getByTestId("chat-input")).toHaveValue("draft");
        await page.reload();
        await expect(page.getByTestId("staff-member").first()).toBeVisible();
        await expect(page.getByTestId("chat-input")).toBeVisible();
        await expect(card(page)).toHaveCount(0);
      });
    });
  }
}

test.describe("one size", () => {
  test.use({ viewport: SIZES[0] });

  test("adding posts and staff from the card: added, and the time view stays", async ({ page }) => {
    const empty = {
      rosters: [{ id: "r1", name: "", posts: [], hours: [{ id: "h1", value: "08:00" }], endTime: "18:00", assignments: [], manuallyEditedSlots: {}, scheduleMode: "24h", startDate: "2026-05-03", cachedWeeklyState: null }],
      activeRosterId: "r1",
      userShiftData: [],
      qualifications: [],
      hasInitialized: true,
    };
    await open(page, "en", { [LOCAL_STORAGE_KEY]: JSON.stringify(empty) });
    expect(await states(page)).toEqual(["current", "todo", "todo", "todo"]);
    const time = page.locator('[data-group="time"]');
    await time.click();
    await expect(page.getByTestId("setup-next")).toHaveText("Add posts");
    await page.getByTestId("setup-next").click();
    await expect(page.getByTestId("setup-next")).toHaveText("Add staff");
    await expect(time).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("setup-next").click();
    await expect(page.getByTestId("staff-member")).toHaveCount(1);
    expect(await states(page)).toEqual(["done", "done", "current", "todo"]);
  });

  test("the maximized roster hides the card with its column, and it is back afterwards", async ({ page }) => {
    await open(page, "he");
    await page.getByTestId("roster-maximize-toggle").click();
    await expect(card(page)).toBeHidden();
    await page.getByTestId("roster-maximize-toggle").click();
    await expect(card(page)).toBeVisible();
  });

  test("the short window has no card; a wide one brings it back into the same chat", async ({ page }) => {
    await open(page, "he");
    await page.getByTestId("chat-input").fill("draft");
    await page.setViewportSize({ width: 1440, height: 420 });
    await expect(page.locator('[data-compact="true"]')).toBeVisible();
    await expect(card(page)).toHaveCount(0);
    await page.setViewportSize(SIZES[0]);
    await expect(card(page)).toBeVisible();
    await expect(page.getByTestId("chat-input")).toHaveValue("draft");
  });
});
