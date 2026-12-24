import type { Page } from "@playwright/test";
import { expect, setFixedTime, test } from "../fixtures";
import { HEBREW_NAME, seedRoster, solvableRoster } from "../seeds";

const TEAM = ["Emma", "Liam", "Olivia", HEBREW_NAME];
const MORNING = "08:00 → 12:00";
const NOON = "12:00 → 16:00";

const heading = (page: Page, title: string) => page.getByRole("button", { name: title }).and(page.locator("[aria-expanded]"));
const row = (page: Page, card: string, label: string) =>
  heading(page, card).locator("..").getByRole("button").filter({ hasText: label });
const conflict = (page: Page, card: string, label: string) => row(page, card, label).getByTestId("conflict-icon");
const groupBy = (page: Page, name: "Post" | "Time") =>
  page.getByTestId("roster-group-toggle").getByRole("button", { name });
const toggleAll = (page: Page) => page.getByTestId("roster-toggle-all");
const sheet = (page: Page) => page.getByTestId("reassign-sheet");
const candidate = (page: Page, name: string) => sheet(page).getByRole("button").filter({ hasText: name });

async function assign(page: Page, card: string, label: string, name: string) {
  await row(page, card, label).click();
  await candidate(page, name).click();
  await expect(sheet(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await setFixedTime(page, "2026-05-03T06:00:00");
});

test.describe("grouping", () => {
  test("by post first, then by time, and the choice survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"], Bar: [null, HEBREW_NAME] } }) });
    await expect(groupBy(page, "Post")).toHaveAttribute("aria-pressed", "true");
    await expect(row(page, "Kitchen", MORNING)).toContainText("Emma");
    await expect(row(page, "Kitchen", NOON)).toContainText("Unassigned");
    await expect(row(page, "Bar", NOON)).toContainText(HEBREW_NAME);

    await groupBy(page, "Time").click();
    const expectByTime = async () => {
      await expect(groupBy(page, "Time")).toHaveAttribute("aria-pressed", "true");
      await expect(row(page, MORNING, "Kitchen")).toContainText("Emma");
      await expect(row(page, MORNING, "Bar")).toContainText("Unassigned");
      await expect(row(page, NOON, "Bar")).toContainText(HEBREW_NAME);
    };
    await expectByTime();
    await reloadApp();
    await expectByTime();
  });

  test("a tap on a card's heading closes and opens it", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await heading(page, "Kitchen").click();
    await expect(heading(page, "Kitchen")).toHaveAttribute("aria-expanded", "false");
    await expect(row(page, "Kitchen", MORNING)).toBeHidden();
    await expect(row(page, "Bar", MORNING)).toBeVisible();
    await heading(page, "Kitchen").click();
    await expect(row(page, "Kitchen", MORNING)).toBeVisible();
  });

  test("collapse all closes every card, expand all opens them", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await expect(toggleAll(page)).toHaveAccessibleName("Collapse all");
    await toggleAll(page).click();
    await expect(toggleAll(page)).toHaveAccessibleName("Expand all");
    for (const name of ["Kitchen", "Bar"]) await expect(heading(page, name)).toHaveAttribute("aria-expanded", "false");
    await toggleAll(page).click();
    for (const name of ["Kitchen", "Bar"]) await expect(row(page, name, MORNING)).toBeVisible();
  });

  test("collapse all is not offered for a single card", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ posts: ["Kitchen"] }) });
    await expect(row(page, "Kitchen", MORNING)).toBeVisible();
    await expect(toggleAll(page)).toBeHidden();
  });

  test("during the day the current shift is marked, and only it and the next one start open", async ({ page, openApp }) => {
    await setFixedTime(page, "2026-05-03T11:00:00");
    await openApp({ seed: solvableRoster({ shifts: 4, assignments: { Kitchen: ["Emma"] } }) });
    await expect(row(page, "Kitchen", "10:00 → 12:00")).toContainText("NOW");
    await expect(page.getByText("NOW", { exact: true })).toHaveCount(2);
    await groupBy(page, "Time").click();
    await expect(heading(page, "10:00 → 12:00")).toContainText("NOW");
    await expect(heading(page, "08:00 → 10:00")).toHaveAttribute("aria-expanded", "false");
    await expect(heading(page, "10:00 → 12:00")).toHaveAttribute("aria-expanded", "true");
    await expect(heading(page, "12:00 → 14:00")).toHaveAttribute("aria-expanded", "true");
    await expect(heading(page, "14:00 → 16:00")).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("reassign sheet", () => {
  test("names the post and the shift, and a tap on a person assigns them", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster() });
    await row(page, "Bar", NOON).click();
    await expect(sheet(page)).toContainText("Update Post Assignment");
    await expect(sheet(page).getByRole("heading", { name: "Bar" })).toBeVisible();
    await expect(sheet(page)).toContainText(NOON);
    await expect(sheet(page).getByRole("button")).toContainText([...TEAM, "Unassign"]);
    await candidate(page, HEBREW_NAME).click();
    await expect(sheet(page)).toBeHidden();
    await expect(row(page, "Bar", NOON)).toContainText(HEBREW_NAME);
    await expect(row(page, "Bar", MORNING)).toContainText("Unassigned");
    await reloadApp();
    await expect(row(page, "Bar", NOON)).toContainText(HEBREW_NAME);
  });

  test("works from the time view too", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await groupBy(page, "Time").click();
    await assign(page, NOON, "Kitchen", "Liam");
    await expect(row(page, NOON, "Kitchen")).toContainText("Liam");
    await expect(row(page, MORNING, "Kitchen")).toContainText("Unassigned");
  });

  test("another person takes the place of the assigned one", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await assign(page, "Kitchen", MORNING, "Liam");
    await expect(row(page, "Kitchen", MORNING)).toContainText("Liam");
    await expect(row(page, "Kitchen", MORNING)).not.toContainText("Emma");
  });

  test("Unassign empties the shift, and it survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", "Liam"] } }) });
    await row(page, "Kitchen", MORNING).click();
    await sheet(page).getByRole("button", { name: "Unassign" }).click();
    await expect(sheet(page)).toBeHidden();
    await expect(row(page, "Kitchen", MORNING)).toContainText("Unassigned");
    await reloadApp();
    await expect(row(page, "Kitchen", MORNING)).toContainText("Unassigned");
    await expect(row(page, "Kitchen", NOON)).toContainText("Liam");
  });

  test("a tap outside or the phone's back button closes it and changes nothing", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await row(page, "Kitchen", MORNING).click();
    await expect(sheet(page)).toBeVisible();
    await page.mouse.click(200, 40);
    await expect(sheet(page)).toBeHidden();
    await row(page, "Kitchen", MORNING).click();
    await expect(sheet(page)).toBeVisible();
    await page.goBack();
    await expect(sheet(page)).toBeHidden();
    await expect(row(page, "Kitchen", MORNING)).toContainText("Emma");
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
    await row(page, "Kitchen", MORNING).click();
    await expect(sheet(page).getByRole("button")).toContainText([HEBREW_NAME, "Liam", "Olivia", "Emma", "Unassign"]);
    await expect(candidate(page, HEBREW_NAME).getByTestId("candidate-note")).toHaveCount(0);
    await expect(candidate(page, "Liam").getByTestId("candidate-note")).toHaveText("Already at Bar");
    await expect(candidate(page, "Olivia").getByTestId("candidate-note")).toHaveText("Unavailable");
    await expect(candidate(page, "Emma").getByTestId("candidate-note")).toHaveText("Not qualified: Chef");
    await expect(page.getByTestId("reassign-conflict")).toBeHidden();
  });
});

test.describe("conflicts", () => {
  test("double booked: both rows are marked, the sheet explains, and fixing one clears both", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await expect(page.getByTestId("conflict-icon")).toHaveCount(0);
    await assign(page, "Bar", MORNING, "Emma");
    await expect(conflict(page, "Kitchen", MORNING)).toHaveAccessibleName("Also at Bar in this shift");
    await expect(conflict(page, "Bar", MORNING)).toHaveAccessibleName("Also at Kitchen in this shift");
    await row(page, "Bar", MORNING).click();
    await expect(page.getByTestId("reassign-conflict")).toHaveText("Also at Kitchen in this shift");
    await candidate(page, "Liam").click();
    await expect(page.getByTestId("conflict-icon")).toHaveCount(0);
  });

  test("marked unavailable: only the shift the person cannot do is marked", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        staff: ["Emma", "Liam", "Olivia", { name: HEBREW_NAME, unavailable: { Kitchen: [1] } }],
        assignments: { Kitchen: [HEBREW_NAME, HEBREW_NAME] },
      }),
    });
    await expect(page.getByTestId("conflict-icon")).toHaveCount(1);
    await expect(conflict(page, "Kitchen", NOON)).toHaveAccessibleName("Marked unavailable for this shift");
    await row(page, "Kitchen", NOON).click();
    await expect(page.getByTestId("reassign-conflict")).toHaveText("Marked unavailable for this shift");
  });

  test("missing qualification: a required one is marked, in the time view as well, a preferred one is not", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        staff: ["Emma", "Liam", { name: "Olivia", qualifications: ["Chef"] }, { name: HEBREW_NAME, qualifications: ["Chef"] }],
        posts: [{ name: "Kitchen", required: ["Chef"] }, { name: "Bar", preferred: ["Chef"] }],
        assignments: { Kitchen: ["Emma", "Olivia"], Bar: ["Liam"] },
      }),
    });
    await expect(page.getByTestId("conflict-icon")).toHaveCount(1);
    await expect(conflict(page, "Kitchen", MORNING)).toHaveAccessibleName("Missing qualification: Chef");
    await groupBy(page, "Time").click();
    await expect(page.getByTestId("conflict-icon")).toHaveCount(1);
    await expect(conflict(page, MORNING, "Kitchen")).toHaveAccessibleName("Missing qualification: Chef");
  });
});

test.describe("clear assignments", () => {
  const open = (page: Page) => page.getByRole("button", { name: "Clear All Assignments?" }).click();
  const dialog = (page: Page) => page.getByRole("dialog", { name: "Clear All Assignments?" });

  test("Cancel and the phone's back button keep everyone in place", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await open(page);
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toBeHidden();
    await open(page);
    await expect(dialog(page)).toBeVisible();
    await page.goBack();
    await expect(dialog(page)).toBeHidden();
    await expect(row(page, "Kitchen", MORNING)).toContainText("Emma");
  });

  test("Clear empties every shift, keeps people and posts, and survives a reload", async ({ page, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME], Bar: ["Liam"] } }) });
    await open(page);
    await dialog(page).getByRole("button", { name: "Clear", exact: true }).click();
    await expect(dialog(page)).toBeHidden();
    const expectCleared = async () => {
      for (const post of ["Kitchen", "Bar"])
        for (const shift of [MORNING, NOON]) await expect(row(page, post, shift)).toContainText("Unassigned");
      await expect(page.getByTestId("assignments-summary")).toContainText("Staff: 4");
    };
    await expectCleared();
    await reloadApp();
    await expectCleared();
  });
});

test.describe("summary", () => {
  test("counts posts and staff", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ staff: TEAM.slice(0, 3), assignments: { Kitchen: ["Emma"] } }) });
    await expect(page.getByTestId("assignments-summary")).toHaveText(/Posts: 2\s*Staff: 3/);
  });

  test("names the qualified people the roster is missing", async ({ page, openApp }) => {
    await openApp({
      seed: solvableRoster({
        qualifications: ["Chef"],
        posts: [{ name: "Kitchen", required: ["Chef"] }, "Bar"],
        assignments: { Bar: ["Liam"] },
      }),
    });
    await expect(page.getByTestId("roster-missing-qualified")).toContainText("Chef");
  });
});
