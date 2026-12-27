import { test } from "../fixtures";
import { checkClosedByBrowser, checkFullRun, checkSchedulerOnly } from "../speedCheck";

test("times the model, the replies, the week and both together, and leaves the visitor's storage alone", async ({ page }) => {
  test.setTimeout(120_000);
  await checkFullRun(page);
});

test("scheduler only: fills the week without the assistant", async ({ page }) => {
  test.setTimeout(120_000);
  await checkSchedulerOnly(page);
});

test("says where it stopped when the browser closed the page", async ({ page }) => {
  await checkClosedByBrowser(page);
});
