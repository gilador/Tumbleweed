import { expect, expectOnlyAllowed, names, settle, test } from "../analytics";
import { solvableRoster } from "../seeds";

test("the dev site asks the same question, and tags what it sends as dev", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster() });
  const prompt = page.getByTestId("analytics-prompt");
  await expect(prompt).toBeVisible();
  await settle(page);
  expect(names(sent)).toEqual([]);
  await prompt.getByRole("button", { name: "Save choice" }).click();
  await page.getByTestId("add-position-button").click();
  await expect.poll(() => names(sent)).toEqual(["$pageview", "post-add"]);
  expectOnlyAllowed(sent, "app", "dev");
});
