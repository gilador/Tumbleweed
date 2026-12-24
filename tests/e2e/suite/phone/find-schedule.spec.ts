import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_VIEW = { "tw-roster-period-view": "day" };

const button = (page: Page) => page.getByTestId("find-schedule-button");
const toasts = (page: Page) => page.getByTestId("toast-stack");
/** The roster's shift rows, post after post: "08:00 → 12:00 Emma". */
const rows = (page: Page) => page.getByRole("button", { name: /^\d\d:\d\d → \d\d:\d\d/ });
const emptyRows = (page: Page) => rows(page).filter({ hasText: "Unassigned" });
const doneDays = (page: Page) => page.getByRole("tab", { name: /assigned$/ });
const openTab = (page: Page, name: string) => page.getByRole("navigation").getByRole("button", { name }).click();

async function solve(page: Page) {
  await button(page).click();
  await expect(toasts(page)).toContainText(/Shift assignments have been optimized successfully \(.+\)/);
  await expect(button(page)).toHaveText("Schedule is optimal");
}

/** Who is in each shift shown, post after post. */
async function readRoster(page: Page, posts: number, team: string[]): Promise<(string | undefined)[][]> {
  const names = (await rows(page).allTextContents()).map((text) => team.find((name) => text.includes(name)));
  const perPost = names.length / posts;
  return Array.from({ length: posts }, (_, post) => names.slice(post * perPost, (post + 1) * perPost));
}

function expectSolverRules(roster: (string | undefined)[][]) {
  expect(roster.flat()).not.toContain(undefined);
  const shifts = roster[0].map((_, shift) => roster.map((post) => post[shift]));
  for (const [i, people] of shifts.entries()) {
    expect(new Set(people).size, `nobody twice in shift ${i + 1}`).toBe(people.length);
    const before = shifts[i - 1] ?? [];
    expect(people.filter((name) => before.includes(name)), `nobody in shifts ${i} and ${i + 1}`).toEqual([]);
  }
}

/** Holds the solver's answers after the first `letThrough` solves (a week: one per day), until releaseSolver. Before openApp. */
async function holdSolver(page: Page, letThrough = 0) {
  await page.addInitScript((letThrough) => {
    let left = letThrough;
    let waiting: (() => void)[] = [];
    window.addEventListener("suite-release-solver", () => {
      left = Infinity;
      waiting.forEach((send) => send());
      waiting = [];
    });
    window.Worker = class extends Worker {
      readonly solves: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.solves = String(url).includes("shiftSolver");
      }
      postMessage(message: unknown) {
        if (!this.solves || left-- > 0) super.postMessage(message);
        else waiting.push(() => super.postMessage(message));
      }
    };
  }, letThrough);
}

const releaseSolver = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("suite-release-solver")));

async function startHeldRun(page: Page) {
  await button(page).click();
  await expect(button(page)).toHaveAccessibleName("Stop the calculation");
  await expect(button(page)).toHaveAttribute("aria-busy", "true");
}

test.describe("a roster that can be filled", () => {
  test("the first-steps card points at the button; the run fills every shift and says so", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster(), storage: { "tw-setup-qualifications-skipped": "1" } });
    await expect(page.getByTestId("setup-checklist")).toContainText("Tap a row to assign by hand, or fill them all automatically.");
    await expect(emptyRows(page)).toHaveCount(4);
    await solve(page);
    await expect(emptyRows(page)).toHaveCount(0);
    const roster = await readRoster(page, 2, TEAM);
    expectSolverRules(roster);
    expect(roster.flat().sort()).toEqual([...TEAM].sort());
    await expect(page.getByTestId("setup-checklist")).toBeHidden();
  });

  test("more shifts than people: shared evenly, nobody in two shifts in a row", async ({ page, openApp }) => {
    const team = [...TEAM, "Noah"];
    await openApp({ seed: solvableRoster({ staff: team, shifts: 4 }) });
    await solve(page);
    await expect(rows(page)).toHaveCount(8);
    const roster = await readRoster(page, 2, team);
    expectSolverRules(roster);
    const counts = team.map((name) => roster.flat().filter((who) => who === name).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  test("availability and required qualifications decide who goes where", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        staff: [
          { name: "Emma", qualifications: ["Chef"], unavailable: { Kitchen: [0] } },
          { name: "Liam", qualifications: ["Chef"] },
          { name: "Olivia", unavailable: { Bar: [0] } },
          HEBREW_NAME,
        ],
      }),
    });
    await solve(page);
    expect(await readRoster(page, 2, TEAM)).toEqual([
      ["Liam", "Emma"],
      [HEBREW_NAME, "Olivia"],
    ]);
    await expect(page.getByTestId("conflict-icon")).toHaveCount(0);
  });

  test("the result survives a reload, still optimal", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster() });
    await solve(page);
    const roster = await readRoster(page, 2, TEAM);
    await reloadApp();
    await expect(button(page)).toHaveText("Schedule is optimal");
    expect(await readRoster(page, 2, TEAM)).toEqual(roster);
  });
});

test.describe("an optimal schedule", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await solve(page);
  });

  test("tapping the button again changes nothing", async ({ page }) => {
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    const roster = await readRoster(page, 2, TEAM);
    await expect(toasts(page)).toBeHidden();
    await button(page).click({ force: true });
    await expect(button(page)).toHaveText("Schedule is optimal");
    await expect(toasts(page)).toBeHidden();
    expect(await readRoster(page, 2, TEAM)).toEqual(roster);
  });

  test("a change by hand makes it ready to run again", async ({ page }) => {
    await rows(page).first().click();
    await page.getByTestId("reassign-sheet").getByRole("button", { name: "Unassign" }).click();
    await expect(emptyRows(page)).toHaveCount(1);
    await expect(button(page)).toHaveText("Find a schedule");
    await solve(page);
    await expect(emptyRows(page)).toHaveCount(0);
  });
});

test.describe("a roster that cannot be filled", () => {
  test("too few people: says how many are missing, marks the Staff tab and assigns nobody", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma"] }) });
    await button(page).click();
    const alert = page.getByRole("alert").filter({ hasText: "Not enough staff to cover all shifts: 3 more needed." });
    await expect(alert).toBeVisible();
    await expect(page.getByTestId("tab-dot-staff")).toBeVisible();
    await expect(rows(page)).toHaveCount(4);
    await expect(emptyRows(page)).toHaveCount(4);
    await alert.getByRole("button", { name: "Close toast" }).click();
    await expect(alert).toBeHidden();
  });

  test("nobody has the required qualification: named, and the button is off", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({ qualifications: ["Chef"], posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"] }),
      storage: { "tw-setup-done": "1" },
    });
    await expect(page.getByTestId("roster-missing-qualified")).toHaveText(/Missing people qualified as ".?Chef.?": 2/);
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await button(page).click({ force: true });
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(emptyRows(page)).toHaveCount(4);
  });

  test("nobody is available for a shift: points at availability; once fixed, the run succeeds", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: TEAM.map((name) => ({ name, unavailable: { Kitchen: [0] } })) }) });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("There are enough staff, but their availability cannot cover every shift");
    await expect(emptyRows(page)).toHaveCount(4);
    await expect(page.getByTestId("tab-dot-staff")).toBeVisible();
    await openTab(page, "Staff");
    await page.locator("[data-staff-row-id]").getByText("Emma").click();
    await page.getByRole("button", { name: "Kitchen, 08:00 → 12:00: Unavailable" }).click();
    await expect(page.getByRole("button", { name: "Kitchen, 08:00 → 12:00: Available" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await openTab(page, "Assignments");
    await solve(page);
    expect((await readRoster(page, 2, TEAM))[0][0]).toBe("Emma");
    await expect(page.getByTestId("tab-dot-staff")).toBeHidden();
  });

  test("nobody at all: the button is off", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: [] }) });
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
  });
});

test.describe("during the run", () => {
  test("Stop leaves the roster as it was, and it can run again", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await startHeldRun(page);
    await button(page).click();
    await expect(toasts(page)).toContainText("Calculation stopped. The roster is as it was.");
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(emptyRows(page)).toHaveCount(3);
    await expect(rows(page).first()).toContainText("Emma");
    await releaseSolver(page);
    await solve(page);
    await expect(emptyRows(page)).toHaveCount(0);
  });

  test("assigning someone by hand stops the run and keeps the change", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster() });
    await startHeldRun(page);
    await rows(page).first().click();
    await page.getByTestId("reassign-sheet").getByRole("button", { name: HEBREW_NAME }).click();
    await expect(rows(page).first()).toContainText(HEBREW_NAME);
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("The roster changed during the calculation, so it was stopped.");
    await expect(emptyRows(page)).toHaveCount(3);
    await expect(rows(page).first()).toContainText(HEBREW_NAME);
  });

  test("the run goes on while another tab is open", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster() });
    await startHeldRun(page);
    await openTab(page, "Staff");
    await openTab(page, "Assignments");
    await expect(button(page)).toHaveAccessibleName("Stop the calculation");
    await releaseSolver(page);
    await expect(button(page)).toHaveText("Schedule is optimal");
    await expect(emptyRows(page)).toHaveCount(0);
  });

  test("another roster shows that one is being calculated, and stays empty", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster({ name: "Morning", rosters: [{ name: "Evening", posts: ["Door"], shifts: 1 }] }) });
    await startHeldRun(page);
    await page.getByRole("button", { name: "Morning" }).click();
    await page.getByRole("menu").getByText("Evening").click();
    await expect(button(page)).toHaveAttribute("title", "Calculating another roster…");
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("Shift assignments have been optimized successfully");
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(rows(page)).toHaveText([/Unassigned$/]);
  });
});

test.describe("a week", () => {
  test("it is solved day by day, with a mark on each finished day", async ({ page, openApp }) => {
    await holdSolver(page, 2);
    await openApp({ seed: solvableWeek(), storage: DAY_VIEW });
    await button(page).click();
    await expect(button(page)).toContainText("Day 3 of 7");
    await expect(doneDays(page)).toHaveCount(2);
    await expect(emptyRows(page)).toHaveCount(0);
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("Shift assignments have been optimized successfully");
    await expect(button(page)).toHaveText("Schedule is optimal");
    await expect(doneDays(page)).toHaveCount(7);
  });

  test("every day is filled, and nobody works two days in a row", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek(), storage: DAY_VIEW });
    await solve(page);
    const week: (string | undefined)[][] = [[], []];
    for (const day of DAYS) {
      const tab = page.getByRole("tab", { name: day });
      await tab.click();
      await expect(tab).toHaveAttribute("aria-selected", "true");
      const [kitchen, bar] = await readRoster(page, 2, TEAM);
      week[0].push(...kitchen);
      week[1].push(...bar);
    }
    expect(week[0]).toHaveLength(7);
    expectSolverRules(week);
  });

  test("Stop takes back the days already written", async ({ page, openApp }) => {
    await holdSolver(page, 2);
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }), storage: DAY_VIEW });
    await button(page).click();
    await expect(doneDays(page)).toHaveCount(2);
    await button(page).click();
    await expect(toasts(page)).toContainText("Calculation stopped. The roster is as it was.");
    await expect(doneDays(page)).toHaveCount(0);
    await expect(rows(page)).toHaveText([/Emma$/, /Unassigned$/]);
    await page.getByRole("tab", { name: "Monday" }).click();
    await expect(emptyRows(page)).toHaveCount(2);
  });

  test("too few people for a week: says how many are missing", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia"] }), storage: DAY_VIEW });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("Not enough staff to cover all shifts: 1 more needed.");
    await expect(emptyRows(page)).toHaveCount(2);
  });
});
