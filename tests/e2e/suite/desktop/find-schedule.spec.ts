import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, solvableRoster, solvableWeek } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];

const button = (page: Page) => page.getByTestId("find-schedule-button");
const toasts = (page: Page) => page.getByTestId("toast-stack");
const hint = (page: Page, text: string | RegExp) => page.getByTestId("schedule-section").getByTitle(text);
const cells = (page: Page) => page.locator("[data-pi][data-si]");
const cell = (page: Page, post: number, shift: number) => page.locator(`[data-pi="${post}"][data-si="${shift}"]`);
const filled = (page: Page) => page.getByTestId("who-chip");
const weekCells = (page: Page) => page.getByTestId("weekly-roster-grid").getByRole("gridcell");
const doneDays = (page: Page) => page.getByTestId("day-strip-slot").getByRole("tab", { name: /assigned$/ });

const choosePerson = (page: Page, name: string) => page.getByTestId("staff-member").filter({ hasText: name }).click();
const showWeek = (page: Page) => page.getByRole("button", { name: "Weekly", exact: true }).click();

async function assign(page: Page, post: number, shift: number, name: string) {
  await cell(page, post, shift).click();
  await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option", { name }).click();
}

async function solve(page: Page) {
  await button(page).click();
  await expect(toasts(page)).toContainText(/Shift assignments have been optimized successfully \(.+\)/);
  await expect(button(page)).toHaveText("Schedule is optimal");
}

/** Who is in each shift, post after post. */
async function readRoster(page: Page, posts: number, team: string[]): Promise<(string | undefined)[][]> {
  const read = await cells(page).evaluateAll((all) =>
    all.map((el) => ({ post: Number(el.getAttribute("data-pi")), text: el.textContent ?? "" }))
  );
  return Array.from({ length: posts }, (_, post) =>
    read.filter((c) => c.post === post).map((c) => team.find((name) => c.text.includes(name)))
  );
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
  test("the hint says what to press; the run fills every shift and says so", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await expect(hint(page, 'Press "Find a schedule" to create assignments')).toBeVisible();
    await expect(filled(page)).toHaveCount(0);
    await solve(page);
    await expect(filled(page)).toHaveCount(4);
    await expect(hint(page, /Press "Find a schedule"/)).toBeHidden();
    const roster = await readRoster(page, 2, TEAM);
    expectSolverRules(roster);
    expect(roster.flat().sort()).toEqual([...TEAM].sort());
  });

  test("more shifts than people: shared evenly, nobody in two shifts in a row", async ({ page, openApp }) => {
    const team = [...TEAM, "Noah"];
    await openApp({ seed: solvableRoster({ staff: team, shifts: 4 }) });
    await solve(page);
    await expect(filled(page)).toHaveCount(8);
    const roster = await readRoster(page, 2, team);
    expectSolverRules(roster);
    const counts = team.map((name) => roster.flat().filter((who) => who === name).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId("conflict-icon")).toHaveCount(0);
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

  test("a preferred qualification seats its holder at that post", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        shifts: 1,
        qualifications: ["Barista"],
        posts: ["Kitchen", { name: "Bar", preferred: ["Barista"] }],
        staff: [{ name: "Emma", qualifications: ["Barista"] }, "Liam"],
      }),
    });
    await solve(page);
    expect(await readRoster(page, 2, TEAM)).toEqual([["Liam"], ["Emma"]]);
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

  test("pressing the button again changes nothing", async ({ page }) => {
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    const roster = await readRoster(page, 2, TEAM);
    await expect(toasts(page)).toBeHidden();
    await button(page).click({ force: true });
    await expect(button(page)).toHaveText("Schedule is optimal");
    await expect(toasts(page)).toBeHidden();
    expect(await readRoster(page, 2, TEAM)).toEqual(roster);
  });

  test("a change by hand makes it ready to run again", async ({ page }) => {
    await cell(page, 0, 0).click();
    await page.getByRole("dialog", { name: "Assign worker" }).getByRole("option").first().click();
    await expect(filled(page)).toHaveCount(3);
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(hint(page, 'The schedule changed. Press "Find a schedule" again')).toBeVisible();
    await solve(page);
    await expect(filled(page)).toHaveCount(4);
  });

  test("a change in availability makes it ready to run again, and the new run follows it", async ({ page }) => {
    await choosePerson(page, "Emma");
    await page.getByRole("button", { name: "Toggle entire hour column availability 08:00" }).click();
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(button(page)).not.toHaveAttribute("aria-disabled");
    await solve(page);
    const roster = await readRoster(page, 2, TEAM);
    expectSolverRules(roster);
    expect(roster.map((post) => post[0])).not.toContain("Emma");
  });
});

test.describe("a roster that cannot be filled", () => {
  test("too few people: says how many are missing and assigns nobody", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma"] }) });
    await expect(hint(page, "Not enough staff: 0 slots available but 4 needed")).toBeVisible();
    await button(page).click();
    const alert = page.getByRole("alert").filter({ hasText: "Not enough staff to cover all shifts: 3 more needed." });
    await expect(alert).toBeVisible();
    await expect(filled(page)).toHaveCount(0);
    await alert.getByRole("button", { name: "Close toast" }).click();
    await expect(alert).toBeHidden();
  });

  test("nobody has the required qualification: named, and the button is off", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ qualifications: ["Chef"], posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"] }) });
    await expect(hint(page, /Missing people qualified as ".?Chef.?": 2/)).toBeVisible();
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await button(page).hover();
    await expect(page.getByRole("tooltip")).toContainText(/Missing people qualified as ".?Chef.?": 2/);
    await button(page).click({ force: true });
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(filled(page)).toHaveCount(0);
  });

  test("nobody is available for a shift: points at availability; once fixed, the run succeeds", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: TEAM.map((name) => ({ name, unavailable: { Kitchen: [0] } })) }) });
    await button(page).click();
    const alert = page.getByRole("alert").filter({ hasText: "There are enough staff, but their availability cannot cover every shift" });
    await expect(alert).toContainText("Problematic time slots where no users are available");
    await expect(filled(page)).toHaveCount(0);
    await choosePerson(page, "Emma");
    await page.getByRole("button", { name: "Kitchen, 08:00: Unavailable" }).click();
    await solve(page);
    expect((await readRoster(page, 2, TEAM))[0][0]).toBe("Emma");
  });

  test("a failed run keeps the assignments made by hand", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        staff: TEAM.map((name) => ({ name, unavailable: { Kitchen: [0] } })),
        assignments: { Bar: ["Emma", HEBREW_NAME] },
      }),
    });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("availability cannot cover every shift");
    expect(await readRoster(page, 2, TEAM)).toEqual([
      [undefined, undefined],
      ["Emma", HEBREW_NAME],
    ]);
  });

  test("after an availability failure the hint does not ask for more staff", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: TEAM.map((name) => ({ name, unavailable: { Kitchen: [0] } })) }) });
    await button(page).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(hint(page, /Not enough staff/)).toBeHidden();
  });

  test("adding the missing people clears the warning", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: ["Emma"] }) });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("3 more needed");
    for (let i = 0; i < 3; i++) await page.getByTestId("staff-add").click();
    await expect(page.getByTestId("staff-member")).toHaveCount(4);
    await expect(hint(page, 'Press "Find a schedule" to create assignments')).toBeVisible();
  });

  test("nobody at all: asks for staff, and the button is off", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: [] }) });
    await expect(hint(page, "Add staff members to get started")).toBeVisible();
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
  });

  test("no posts: asks for posts", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts: [] }) });
    await expect(hint(page, "Add posts to define positions")).toBeVisible();
  });

  test("the solver cannot be loaded: says so, and a second try works", async ({ page, openApp }) => {
    const engine = (url: URL) => url.pathname.endsWith(".wasm") && !url.searchParams.has("url");
    await page.route(engine, (route) => route.abort());
    await openApp({ seed: solvableRoster() });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("Couldn't load the scheduling engine. Try again.");
    await expect(filled(page)).toHaveCount(0);
    await page.unroute(engine);
    await solve(page);
    await expect(filled(page)).toHaveCount(4);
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
    await expect(filled(page)).toHaveCount(1);
    await expect(cell(page, 0, 0)).toContainText("Emma");
    await releaseSolver(page);
    await solve(page);
    await expect(filled(page)).toHaveCount(4);
  });

  test("assigning someone by hand stops the run and keeps the change", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster() });
    await startHeldRun(page);
    await assign(page, 1, 1, HEBREW_NAME);
    await expect(cell(page, 1, 1)).toContainText(HEBREW_NAME);
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("The roster changed during the calculation, so it was stopped.");
    await expect(filled(page)).toHaveCount(1);
    await expect(cell(page, 1, 1)).toContainText(HEBREW_NAME);
    await expect(button(page)).toHaveText("Find a schedule");
  });

  test("another roster shows that one is being calculated, and stays empty", async ({ page, openApp }) => {
    await holdSolver(page);
    await openApp({ seed: solvableRoster({ name: "Morning", rosters: [{ name: "Evening", posts: ["Door"], shifts: 1 }] }) });
    await startHeldRun(page);
    await page.getByRole("tab", { name: "Evening" }).click();
    await expect(button(page)).toHaveAccessibleName("Calculating another roster…");
    await expect(button(page)).toHaveAttribute("aria-disabled", "true");
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("Shift assignments have been optimized successfully");
    await expect(button(page)).toHaveText("Find a schedule");
    await expect(filled(page)).toHaveCount(0);
    await page.getByRole("tab", { name: "Morning" }).click();
    await expect(filled(page)).toHaveCount(4);
    await expect(button(page)).toHaveText("Schedule is optimal");
  });
});

test.describe("a week", () => {
  test("it is solved day by day, with a mark on each finished day", async ({ page, openApp }) => {
    await holdSolver(page, 2);
    await openApp({ seed: solvableWeek() });
    await button(page).click();
    await expect(button(page)).toContainText("Day 3 of 7");
    await expect(doneDays(page)).toHaveCount(2);
    await expect(filled(page)).toHaveCount(2);
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("Shift assignments have been optimized successfully");
    await expect(button(page)).toHaveText("Schedule is optimal");
    await expect(doneDays(page)).toHaveCount(7);
  });

  test("every day is filled, and nobody works two days in a row", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableWeek() });
    await solve(page);
    await showWeek(page);
    await expect(weekCells(page)).toHaveCount(14);
    const names = await weekCells(page).allInnerTexts();
    expectSolverRules([names.slice(0, 7), names.slice(7)].map((post) => post.map((text) => TEAM.find((name) => text.includes(name)))));
    await reloadApp();
    await expect(doneDays(page)).toHaveCount(7);
  });

  test("a day someone cannot work goes to others", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Kitchen: [2], Bar: [2] } }, "Noah"] }) });
    await solve(page);
    await showWeek(page);
    await expect(page.getByTestId("cell-0-2")).not.toHaveText("–");
    await expect(page.getByTestId("cell-0-2")).not.toContainText(HEBREW_NAME);
    await expect(page.getByTestId("cell-1-2")).not.toHaveText("–");
    await expect(page.getByTestId("cell-1-2")).not.toContainText(HEBREW_NAME);
  });

  test("Stop takes back the days already written", async ({ page, openApp }) => {
    await holdSolver(page, 2);
    await openApp({ seed: solvableWeek({ assignments: { Kitchen: ["Emma"] } }) });
    await button(page).click();
    await expect(doneDays(page)).toHaveCount(2);
    await button(page).click();
    await expect(toasts(page)).toContainText("Calculation stopped. The roster is as it was.");
    await expect(doneDays(page)).toHaveCount(0);
    await showWeek(page);
    await expect(weekCells(page)).toHaveText(["Emma", ...Array<string>(13).fill("–")]);
  });

  test("an edit during the run stays, and the run's days go back", async ({ page, openApp }) => {
    await holdSolver(page, 1);
    await openApp({ seed: solvableWeek() });
    await button(page).click();
    await expect(doneDays(page)).toHaveCount(1);
    await showWeek(page);
    await page.getByTestId("cell-1-6").click();
    await page.getByTestId("cell-1-6").getByText("Olivia", { exact: true }).click();
    await releaseSolver(page);
    await expect(toasts(page)).toContainText("The roster changed during the calculation, so it was stopped.");
    await expect(weekCells(page)).toHaveText([...Array<string>(13).fill("–"), "Olivia"]);
  });

  test("too few people for a week: says how many are missing", async ({ page, openApp }) => {
    await openApp({ seed: solvableWeek({ staff: ["Emma", "Liam", "Olivia"] }) });
    await button(page).click();
    await expect(page.getByRole("alert")).toContainText("Not enough staff to cover all shifts: 1 more needed.");
    await expect(filled(page)).toHaveCount(0);
  });
});
