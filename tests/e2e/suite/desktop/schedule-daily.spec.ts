import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, seedRoster, solvableRoster } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];
const EMPTY = "click to assign";
const GROUP_BY = {
  en: { position: "Group by position", time: "Group by time" },
  he: { position: "קבץ לפי עמדה", time: "קבץ לפי זמן" },
};

const postCard = (page: Page, name: string) => page.locator('[data-card-id^="post-"]').filter({ hasText: name });
const shiftCards = (page: Page) => page.locator('[data-card-id^="shift-"]');
const cell = (page: Page, postIndex: number, shiftIndex: number) =>
  page.locator(`[data-pi="${postIndex}"][data-si="${shiftIndex}"]`);
const picker = (page: Page) => page.getByRole("dialog", { name: "Assign worker" });
const options = (page: Page) => picker(page).getByRole("option");
const option = (page: Page, name: string) => options(page).filter({ hasText: name });
const conflict = (target: Page | Locator) => target.getByTestId("conflict-icon");
const postMenu = (page: Page) => page.getByRole("menu", { name: "Post actions" });
const staffMenu = (page: Page) => page.getByRole("menu", { name: "Staff actions" });
const person = (page: Page, name: string) => page.getByTestId("staff-member").filter({ hasText: name });
const copiedText = (page: Page) => page.evaluate(() => navigator.clipboard.readText());

async function assign(page: Page, target: Locator, name: string) {
  await target.click();
  await option(page, name).click();
  await expect(picker(page)).toBeHidden();
}

test.describe("grouping", () => {
  test("one card per position first, then one card per time, with the same people", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"], Bar: [null, HEBREW_NAME] } }) });
    const byPosition = page.getByRole("button", { name: "Group by position" });
    const byTime = page.getByRole("button", { name: "Group by time" });
    await expect(byPosition).toHaveAttribute("aria-pressed", "true");
    await expect(postCard(page, "Kitchen")).toContainText("08:00 → 12:00");
    await expect(postCard(page, "Kitchen")).toContainText("12:00 → 16:00");
    await expect(postCard(page, "Kitchen")).toContainText("Emma");

    await byTime.click();
    await expect(byTime).toHaveAttribute("aria-pressed", "true");
    await expect(byPosition).toHaveAttribute("aria-pressed", "false");
    await expect(shiftCards(page)).toContainText(["08:00 → 12:00", "12:00 → 16:00"]);
    await expect(shiftCards(page).nth(0)).toContainText("4h each");
    await expect(shiftCards(page).nth(0)).toContainText("Emma");
    await expect(shiftCards(page).nth(1)).toContainText(HEBREW_NAME);

    await byPosition.click();
    await expect(shiftCards(page)).toHaveCount(0);
    await expect(postCard(page, "Bar")).toContainText(HEBREW_NAME);
  });

  test("assigning works in the time view too", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await page.getByRole("button", { name: "Group by time" }).click();
    await assign(page, cell(page, 1, 0), "Liam");
    await expect(shiftCards(page).nth(0)).toContainText("Liam");
    await expect(shiftCards(page).nth(1)).not.toContainText("Liam");
  });
});

test.describe("assigning in a cell", () => {
  test("a click on an empty cell lists everyone, and a choice fills only that cell", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster() });
    await cell(page, 0, 1).click();
    await expect(options(page)).toContainText(TEAM);
    await option(page, HEBREW_NAME).click();
    await expect(picker(page)).toBeHidden();
    await expect(cell(page, 0, 1)).toContainText(HEBREW_NAME);
    for (const [p, s] of [[0, 0], [1, 0], [1, 1]]) await expect(cell(page, p, s)).toContainText(EMPTY);
    await reloadApp();
    await expect(cell(page, 0, 1)).toContainText(HEBREW_NAME);
  });

  test("a filled cell can be given to someone else", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await assign(page, cell(page, 0, 0), "Liam");
    await expect(cell(page, 0, 0)).toContainText("Liam");
    await expect(cell(page, 0, 0)).not.toContainText("Emma");
  });

  test("unassign is the first choice of a filled cell, and it survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", "Liam"] } }) });
    await cell(page, 0, 0).click();
    await expect(options(page)).toContainText(["Unassign", ...TEAM]);
    await option(page, "Unassign").click();
    await expect(cell(page, 0, 0)).toContainText(EMPTY);
    await expect(cell(page, 0, 1)).toContainText("Liam");
    await reloadApp();
    await expect(cell(page, 0, 0)).toContainText(EMPTY);
  });

  test("unassigning the only assignment leaves nothing to share or clear", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await cell(page, 0, 0).click();
    await option(page, "Unassign").click();
    await expect(cell(page, 0, 0)).toContainText(EMPTY);
    await expect(page.getByRole("button", { name: "Share Schedule" })).toBeDisabled();
    await expect(page.getByTestId("clear-assignments-button")).toBeHidden();
  });

  test("search: shows matching names whatever the case, and Enter picks the first", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await cell(page, 0, 0).click();
    const search = picker(page).getByRole("searchbox");
    await expect(search).toBeFocused();
    await search.fill("LI");
    await expect(options(page)).toContainText(["Liam", "Olivia"]);
    await search.fill("nobody");
    await expect(options(page)).toHaveCount(0);
    await search.fill("נועה");
    await expect(options(page)).toContainText([HEBREW_NAME]);
    await search.press("Enter");
    await expect(cell(page, 0, 0)).toContainText(HEBREW_NAME);
  });

  test("search in a filled cell: Enter picks the match, not Unassign", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await cell(page, 0, 0).click();
    await picker(page).getByRole("searchbox").fill("oliv");
    await picker(page).getByRole("searchbox").press("Enter");
    await expect(cell(page, 0, 0)).toContainText("Olivia");
  });

  test("by keyboard: Enter opens the list, the arrows move, Enter picks and focus returns", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await cell(page, 0, 0).press("Enter");
    const search = picker(page).getByRole("searchbox");
    await expect(search).toBeFocused();
    await search.press("ArrowDown");
    await expect(option(page, "Liam")).toHaveAttribute("aria-selected", "true");
    await search.press("Enter");
    await expect(cell(page, 0, 0)).toContainText("Liam");
    await expect(cell(page, 0, 0)).toBeFocused();
  });

  test("Esc and a click outside close the list and change nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await cell(page, 0, 0).click();
    await expect(picker(page).getByRole("searchbox")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(picker(page)).toBeHidden();
    await cell(page, 0, 0).click();
    await expect(picker(page)).toBeVisible();
    await page.getByTestId("schedule-summary").click();
    await expect(picker(page)).toBeHidden();
    await expect(cell(page, 0, 0)).toContainText("Emma");
  });

  test("notes: busy, unavailable and unqualified people say so and come after the free ones", async ({ page, openApp }) => {
    await openApp({
      seed: seedRoster({
        qualifications: ["Chef"],
        staff: [
          "Emma",
          { name: "Liam", qualifications: ["Chef"] },
          { name: "Olivia", qualifications: ["Chef"], unavailable: { Kitchen: [0] } },
          { name: HEBREW_NAME, qualifications: ["Chef"] },
        ],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        assignments: { Bar: ["Liam"] },
      }),
    });
    await cell(page, 0, 0).click();
    await expect(options(page)).toContainText([HEBREW_NAME, "Liam", "Olivia", "Emma"]);
    await expect(option(page, HEBREW_NAME).getByTestId("candidate-note")).toHaveCount(0);
    await expect(option(page, "Liam").getByTestId("candidate-note")).toHaveText("Already at Bar");
    await expect(option(page, "Olivia").getByTestId("candidate-note")).toHaveText("Unavailable");
    await expect(option(page, "Emma").getByTestId("candidate-note")).toHaveText("Not qualified: Chef");
  });
});

test.describe("conflict icons", () => {
  test("double booked: both cells name the other position, and fixing one clears both", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await expect(conflict(page)).toHaveCount(0);
    await assign(page, cell(page, 1, 0), "Emma");
    await expect(conflict(cell(page, 0, 0))).toHaveAccessibleName("Also at Bar in this shift");
    await expect(conflict(cell(page, 1, 0))).toHaveAccessibleName("Also at Kitchen in this shift");
    await expect(page.getByText("Assignments to check: 2")).toBeVisible();
    await assign(page, cell(page, 1, 0), "Liam");
    await expect(conflict(page)).toHaveCount(0);
    await expect(page.getByText(/^Assignments to check/)).toBeHidden();
  });

  test("marked unavailable: only the shift the person cannot do is marked", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Kitchen: [1] } }],
        assignments: { Kitchen: [HEBREW_NAME, HEBREW_NAME] },
      }),
    });
    await expect(conflict(page)).toHaveCount(1);
    await expect(conflict(cell(page, 0, 1))).toHaveAccessibleName("Marked unavailable for this shift");
  });

  test("missing qualification: a required one is marked, a preferred one is not", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        staff: ["Emma", "Liam", { name: "Olivia", qualifications: ["Chef"] }, { name: HEBREW_NAME, qualifications: ["Chef"] }],
        posts: [{ name: "Kitchen", required: ["Chef"] }, { name: "Bar", preferred: ["Chef"] }],
        assignments: { Kitchen: ["Emma", "Olivia"], Bar: ["Liam"] },
      }),
    });
    await expect(conflict(page)).toHaveCount(1);
    await expect(conflict(cell(page, 0, 0))).toHaveAccessibleName("Missing qualification: Chef");
  });

  test("several problems in one cell are all named, in the time view as well", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        staff: [{ name: "Emma", unavailable: { Kitchen: [0] } }, ...["Liam", "Olivia"].map((name) => ({ name, qualifications: ["Chef"] }))],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        assignments: { Kitchen: ["Emma"], Bar: ["Emma"] },
      }),
    });
    const all = "Also at Bar in this shift · Marked unavailable for this shift · Missing qualification: Chef";
    await expect(conflict(cell(page, 0, 0))).toHaveAccessibleName(all);
    await page.getByRole("button", { name: "Group by time" }).click();
    await expect(conflict(cell(page, 0, 0))).toHaveAccessibleName(all);
  });
});

test.describe("position menu", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster({ posts: ["Kitchen", "שער ראשי"], assignments: { Kitchen: ["Emma"] } }) });
  });

  test("a right click on a card lists the actions, and Esc closes it", async ({ page }) => {
    await postCard(page, "Kitchen").getByText("Kitchen", { exact: true }).click({ button: "right" });
    await expect(postMenu(page).getByRole("menuitem")).toHaveText([
      "Select", "Assign worker", "Requirements…", "Rename", "Copy name", "Delete",
    ]);
    await page.keyboard.press("Escape");
    await expect(postMenu(page)).toBeHidden();
  });

  test("a click elsewhere closes the menu", async ({ page }) => {
    await postCard(page, "Kitchen").getByText("Kitchen", { exact: true }).click({ button: "right" });
    await expect(postMenu(page)).toBeVisible();
    await page.getByTestId("schedule-summary").click();
    await expect(postMenu(page)).toBeHidden();
  });

  test("Assign worker on a shift row fills that shift", async ({ page }) => {
    await postCard(page, "שער ראשי").getByText("12:00 → 16:00").click({ button: "right" });
    await postMenu(page).getByRole("menuitem", { name: "Assign worker" }).click();
    await option(page, "Olivia").click();
    await expect(cell(page, 1, 1)).toContainText("Olivia");
    await expect(cell(page, 1, 0)).toContainText(EMPTY);
  });

  test("Assign worker on the card's name fills its first empty shift", async ({ page }) => {
    await postCard(page, "Kitchen").getByText("Kitchen", { exact: true }).click({ button: "right" });
    await postMenu(page).getByRole("menuitem", { name: "Assign worker" }).click();
    await option(page, "Liam").click();
    await expect(cell(page, 0, 0)).toContainText("Emma");
    await expect(cell(page, 0, 1)).toContainText("Liam");
  });

  test("Requirements opens that position's requirements", async ({ page }) => {
    await postCard(page, "שער ראשי").getByText("שער ראשי", { exact: true }).click({ button: "right" });
    await postMenu(page).getByRole("menuitem", { name: "Requirements…" }).click();
    await expect(page.getByTestId("requirements-popover")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Requirements: שער ראשי" })).toBeVisible();
  });

  test("Copy name puts the position's name on the clipboard", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await postCard(page, "שער ראשי").getByText("שער ראשי", { exact: true }).click({ button: "right" });
    await postMenu(page).getByRole("menuitem", { name: "Copy name" }).click();
    await expect(postMenu(page)).toBeHidden();
    await expect.poll(() => copiedText(page)).toBe("שער ראשי");
  });

  test("Shift+F10 moves the focus into the menu", async ({ page }) => {
    await cell(page, 0, 1).press("Shift+F10");
    await expect(postMenu(page).getByRole("menuitem", { name: "Select" })).toBeFocused();
  });

  test("Shift+F10 on a cell opens it, and the arrows and Enter choose", async ({ page }) => {
    await cell(page, 0, 1).press("Shift+F10");
    await expect(postMenu(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(postMenu(page).getByRole("menuitem", { name: "Assign worker" })).toBeFocused();
    await page.keyboard.press("Enter");
    await option(page, HEBREW_NAME).click();
    await expect(cell(page, 0, 1)).toContainText(HEBREW_NAME);
  });

  test("the time view's rows have the same menu", async ({ page }) => {
    await page.getByRole("button", { name: "Group by time" }).click();
    await shiftCards(page).nth(1).getByText("שער ראשי", { exact: true }).click({ button: "right" });
    await postMenu(page).getByRole("menuitem", { name: "Assign worker" }).click();
    await option(page, "Liam").click();
    await expect(cell(page, 1, 1)).toContainText("Liam");
  });
});

test.describe("staff menu", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: solvableRoster({ qualifications: ["Chef"] }) });
  });

  test("Shift+F10 on a person lists the actions, and Esc closes it", async ({ page }) => {
    await person(page, "Liam").press("Shift+F10");
    await expect(staffMenu(page).getByRole("menuitem")).toHaveText([
      "Select", "Qualifications…", "Rename", "Copy name", "Delete",
    ]);
    await page.keyboard.press("Escape");
    await expect(staffMenu(page)).toBeHidden();
  });

  test("Copy name puts the person's name on the clipboard", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await person(page, HEBREW_NAME).click({ button: "right" });
    await staffMenu(page).getByRole("menuitem", { name: "Copy name" }).click();
    await expect.poll(() => copiedText(page)).toBe(HEBREW_NAME);
  });

  test("Qualifications opens the person's qualifications", async ({ page }) => {
    await person(page, "Liam").click({ button: "right" });
    await staffMenu(page).getByRole("menuitem", { name: "Qualifications…" }).click();
    await expect(page.getByTestId("person-qualifications-popover")).toContainText("Chef");
  });
});

test.describe("clear assignments", () => {
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Clear All Assignments?" });

  test("is offered only when someone is assigned", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await expect(page.getByTestId("clear-assignments-button")).toBeHidden();
    await assign(page, cell(page, 0, 0), "Emma");
    await expect(page.getByTestId("clear-assignments-button")).toBeVisible();
  });

  test("cancel keeps everyone in place", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"], Bar: ["Liam"] } }) });
    await page.getByTestId("clear-assignments-button").click();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(cell(page, 0, 0)).toContainText("Emma");
    await expect(cell(page, 1, 0)).toContainText("Liam");
  });

  test("clear empties every cell, keeps people and positions, and survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME], Bar: ["Liam"] } }) });
    await page.getByTestId("clear-assignments-button").click();
    await dialog(page).getByRole("button", { name: "Clear", exact: true }).click();
    await expect(dialog(page)).toBeHidden();
    const expectCleared = async () => {
      await expect(page.locator("[data-pi]")).toContainText([EMPTY, EMPTY, EMPTY, EMPTY]);
      await expect(page.getByTestId("clear-assignments-button")).toBeHidden();
      await expect(page.getByTestId("staff-member")).toContainText(TEAM);
    };
    await expectCleared();
    await reloadApp();
    await expectCleared();
  });
});

test.describe("summary", () => {
  test("counts positions, shifts and the shift length, and follows a new position", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    const stats = page.getByTestId("schedule-summary").getByTestId("schedule-stats");
    await expect(stats).toHaveText(/2\s*positions\s*·\s*2\s*shifts\/day\s*·\s*4\.0\s*avg shift/);
    await page.getByTestId("add-position-button").click();
    await expect(stats).toContainText(/3\s*positions/);
  });

  test("the notice asks for positions, then for people", async ({ page, openApp }) => {
    await openApp({ seed: seedRoster({ staff: ["Emma"], posts: [] }) });
    await expect(page.getByText("Add posts to define positions")).toBeVisible();
    await page.getByTestId("staff-more").click();
    await page.getByTestId("staff-clear").click();
    await page.getByTestId("staff-clear-confirm").click();
    await expect(page.getByText("Add staff members to get started")).toBeVisible();
  });
});

test.describe("a roster larger than its area", () => {
  const names = Array.from({ length: 14 }, (_, i) => `Position ${i + 1}`);
  const staff = Array.from({ length: 14 }, (_, i) => `Person ${i + 1}`);

  test("arrows bring the hidden cards into view and back", async ({ page, openApp }) => {
    await openApp({ seed: seedRoster({ staff, posts: names, shifts: 1 }) });
    const last = postCard(page, "Position 14");
    await expect(last).not.toBeInViewport();
    await expect(page.getByTestId("schedule-scroll-start")).toBeHidden();
    await expect(async () => {
      await page.getByTestId("schedule-scroll-end").click({ timeout: 1000 });
      await expect(last).toBeInViewport({ timeout: 500 });
    }).toPass();
    await expect(page.getByTestId("schedule-scroll-start")).toBeVisible();
    await page.getByTestId("schedule-scroll-start").click();
    await expect(last).not.toBeInViewport();
  });

  test("a card with more rows says how many and shows them", async ({ page, openApp }) => {
    await openApp({ seed: seedRoster({ staff, posts: names, shifts: 1 }) });
    await page.getByRole("button", { name: "Group by time" }).click();
    const more = page.getByTestId("scroll-more-pill").filter({ hasText: "more position" });
    await expect(more).toHaveText(/^\d+ more positions/);
    await expect(cell(page, 13, 0)).not.toBeInViewport();
    await expect(async () => {
      if (await more.isVisible()) await more.click({ timeout: 1000 });
      await expect(cell(page, 13, 0)).toBeInViewport({ timeout: 500 });
    }).toPass();
    await expect(more).toBeHidden();
  });

  for (const language of ["en", "he"] as const) {
    for (const view of ["position", "time"] as const) {
      test(`the "more" button is centred on the card's bottom border, uncut (${language}, by ${view})`, async ({ page, openApp }) => {
        const seed = view === "time" ? { posts: names, shifts: 1 } : { posts: ["מטבח", "Bar"], shifts: 16 };
        await openApp({ seed: seedRoster({ staff, ...seed }), language });
        await page.getByRole("button", { name: GROUP_BY[language][view] }).click();
        const more = page.getByTestId("scroll-more-pill").first();
        await expect(more).toBeInViewport({ ratio: 1 });
        const card = page.locator(".m-shift-block").filter({ has: more }).first();
        const [pill, box] = [await more.boundingBox(), await card.boundingBox()];
        if (!pill || !box) throw new Error("Not on screen");
        expect(Math.abs(pill.x + pill.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(1);
        expect(Math.abs(pill.y + pill.height / 2 - (box.y + box.height))).toBeLessThanOrEqual(1.5);
        const topmost = await more.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [r.top + 2, r.bottom - 2].map((y) => el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
        });
        expect(topmost).toEqual([true, true]);
      });
    }
  }
});
