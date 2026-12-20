import { test, expect } from "@playwright/test";
import { installInitScript, seedShiftState, waitForApp } from "./helpers";
import fixture from "./fixtures/weekly-view-7d-with-assignments.json" with { type: "json" };

// Weekly (7-day) roster with a person "Noa" and a post "gate", nothing assigned.
function seedState() {
  const state = JSON.parse(JSON.stringify(fixture));
  const roster = state.rosters[0];
  roster.posts = [
    { id: "post-gate", value: "gate" },
    { id: "post-kitchen", value: "kitchen" },
  ];
  roster.assignments = roster.posts.map(() => roster.hours.map(() => null));
  state.userShiftData = state.userShiftData.slice(0, 2);
  state.userShiftData[0].user.name = "Noa";
  state.userShiftData[1].user.name = "Ben";
  delete state.optimizationSignature;
  return { state, startTime: roster.startTime as string };
}

test.beforeEach(async ({ page }) => {
  await installInitScript(page);
});

test.describe("Command panel", () => {
  test("a typed command becomes a card; Yes writes it to the roster and it survives a reload", async ({ page, context }) => {
    const { state, startTime } = seedState();
    await seedShiftState(page, state);
    await waitForApp(page);

    await page.getByRole("button", { name: "Weekly", exact: true }).click();
    await expect(page.getByTestId("weekly-roster-grid")).toBeVisible();

    await page.getByTestId("chat-open").click();
    await page.getByTestId("chat-input").fill(`put Noa on the gate sunday at ${startTime}`);
    await page.getByTestId("chat-send").click();

    const card = page.getByTestId("chat-card");
    await expect(card).toContainText("Noa → gate");

    // Grid cells show a short badge ("No" for Noa); Sunday is the second column.
    const gateRow = page.locator('[data-testid^="cell-0-"]');
    const noa = { hasText: /^No$/ };
    await expect(gateRow.filter(noa)).toHaveCount(0);
    await page.getByTestId("chat-yes").click();
    // the outcome is the app's reply line under the card, not a label on it
    await expect(page.getByTestId("chat-panel").getByText("Done.", { exact: true })).toBeVisible();
    await expect(card).not.toContainText("Applied");
    // the settled card still shows what was offered and what was chosen
    await expect(card.getByTestId("chat-yes")).toBeVisible();
    await expect(card.getByTestId("chat-no")).toBeVisible();
    await expect(card.getByTestId("chat-yes")).toBeDisabled();
    await expect(card.getByTestId("chat-no")).toBeDisabled();
    await expect(card.getByTestId("chat-yes")).toHaveAttribute("aria-pressed", "true");
    await expect(card.getByTestId("chat-no")).toHaveAttribute("aria-pressed", "false");
    await expect(gateRow.filter(noa)).toHaveCount(1);
    await expect(page.getByTestId("cell-0-1")).toHaveText("No");

    // The init scripts re-seed storage on every load of `page`, so reopen the app in a
    // fresh page of the same context (same localStorage, no init scripts).
    const reopened = await context.newPage();
    await reopened.goto("/");
    await expect(reopened.getByRole("main")).toBeVisible({ timeout: 10000 });
    await reopened.getByRole("button", { name: "Weekly", exact: true }).click();
    await expect(reopened.getByTestId("cell-0-1")).toHaveText("No");
  });

  test("closing the panel keeps the conversation: a waiting card survives close and reopen", async ({ page }) => {
    const { state, startTime } = seedState();
    await seedShiftState(page, state);
    await waitForApp(page);

    await page.getByRole("button", { name: "Weekly", exact: true }).click();
    await expect(page.getByTestId("weekly-roster-grid")).toBeVisible();

    await page.getByTestId("chat-open").click();
    await page.getByTestId("chat-input").fill(`put Noa on the gate sunday at ${startTime}`);
    await page.getByTestId("chat-send").click();
    await expect(page.getByTestId("chat-card")).toContainText("Noa → gate");

    await page.getByTestId("chat-close").click();
    await expect(page.getByTestId("chat-panel")).toBeHidden();

    await page.getByTestId("chat-open").click();
    await expect(page.getByTestId("chat-panel")).toBeVisible();
    await expect(page.getByTestId("chat-card")).toContainText("Noa → gate");
    await page.getByTestId("chat-yes").click();
    await expect(page.getByTestId("chat-panel").getByText("Done.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("cell-0-1")).toHaveText("No");
  });

  test("No, a typed yes and a dropped card each leave the card's buttons in the history", async ({ page }) => {
    const { state, startTime } = seedState();
    await seedShiftState(page, state);
    await waitForApp(page);
    await page.getByRole("button", { name: "Weekly", exact: true }).click();
    await page.getByTestId("chat-open").click();
    const input = page.getByTestId("chat-input");
    const cards = page.getByTestId("chat-card");

    // No on a card
    await input.fill(`put Noa on the gate sunday at ${startTime}`);
    await page.getByTestId("chat-send").click();
    await expect(cards).toHaveCount(1);
    await cards.nth(0).getByTestId("chat-no").click();
    await expect(page.getByTestId("chat-panel").getByText("Cancelled. Nothing was changed.", { exact: true })).toBeVisible();
    await expect(cards.nth(0)).not.toContainText("Cancelled");
    await expect(cards.nth(0).getByTestId("chat-yes")).toBeDisabled();
    await expect(cards.nth(0).getByTestId("chat-no")).toBeDisabled();
    await expect(cards.nth(0).getByTestId("chat-no")).toHaveAttribute("aria-pressed", "true");
    await expect(cards.nth(0).getByTestId("chat-yes")).toHaveAttribute("aria-pressed", "false");

    // a typed yes
    await input.fill(`put Noa on the gate sunday at ${startTime}`);
    await page.getByTestId("chat-send").click();
    await expect(cards).toHaveCount(2);
    await input.fill("yes");
    await page.getByTestId("chat-send").click();
    await expect(cards.nth(1)).not.toContainText("Applied");
    await expect(cards.nth(1).getByTestId("chat-yes")).toHaveAttribute("aria-pressed", "true");
    await expect(cards.nth(1).getByTestId("chat-yes")).toBeDisabled();

    // a card dropped by a new command
    await input.fill(`put Ben on the kitchen sunday at ${startTime}`);
    await page.getByTestId("chat-send").click();
    await expect(cards).toHaveCount(3);
    await input.fill(`put Ben on the gate monday at ${startTime}`);
    await page.getByTestId("chat-send").click();
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(2)).toContainText("No longer active");
    await expect(cards.nth(2).getByTestId("chat-yes")).toHaveAttribute("aria-pressed", "false");
    await expect(cards.nth(2).getByTestId("chat-no")).toHaveAttribute("aria-pressed", "false");
    await expect(cards.nth(2).getByTestId("chat-yes")).toBeDisabled();
    // the waiting card is unchanged
    await expect(cards.nth(3).getByTestId("chat-yes")).toBeEnabled();
    await expect(cards.nth(3).getByTestId("chat-yes")).not.toHaveAttribute("aria-pressed", /.*/);
  });

  test("an answered question keeps its options, the chosen one pressed", async ({ page }) => {
    const { state } = seedState();
    await seedShiftState(page, state);
    await waitForApp(page);
    await page.getByTestId("chat-open").click();
    await page.getByTestId("chat-input").fill("add Zed");
    await page.getByTestId("chat-send").click();
    const person = page.getByRole("button", { name: "Add as person", exact: true });
    await person.click();
    await expect(page.getByTestId("chat-panel").getByText("Added person: Zed.", { exact: true })).toBeVisible();
    await expect(page.getByTestId("chat-card")).toHaveCount(0);
    await expect(person).toBeDisabled();
    await expect(person).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Add as post", exact: true })).toHaveAttribute("aria-pressed", "false");
  });

  test("Send is disabled for whitespace-only input", async ({ page }) => {
    const { state } = seedState();
    await seedShiftState(page, state);
    await waitForApp(page);

    await page.getByTestId("chat-open").click();
    const send = page.getByTestId("chat-send");
    await expect(send).toBeDisabled();
    await page.getByTestId("chat-input").fill("   ");
    await expect(send).toBeDisabled();
    await page.getByTestId("chat-input").fill("who is on gate sunday");
    await expect(send).toBeEnabled();
  });
});
