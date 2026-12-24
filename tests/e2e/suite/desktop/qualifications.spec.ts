import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { HEBREW_NAME, seedRoster } from "../seeds";

const BARTENDER = "ברמן";

const team = () =>
  seedRoster({
    qualifications: ["Barista", "Driver", BARTENDER],
    staff: [
      { name: "Emma", qualifications: ["Barista", "Driver"] },
      { name: "Liam", qualifications: ["Driver"] },
      "Olivia",
      { name: HEBREW_NAME, qualifications: [BARTENDER] },
    ],
    posts: ["Kitchen", { name: "Bar", required: [BARTENDER], preferred: ["Barista"] }],
    rosters: [{ name: "Night", posts: [{ name: "Gate", required: [BARTENDER] }] }],
  });

const nobodyQualified = () => seedRoster({ staff: ["Emma", "Liam", "Olivia", HEBREW_NAME], posts: ["Kitchen", "Bar"] });

const pane = (page: Page) => page.getByTestId("qualifications-pane");
const rows = (page: Page) => pane(page).getByTestId(/^qualification-row-/);
const row = (page: Page, name: string) => pane(page).getByRole("button", { name, exact: true });
const newName = (scope: Locator) => scope.getByRole("textbox", { name: "New qualification" });
const nameError = (scope: Locator) => scope.getByTestId("qualification-name-error");
const heading = (page: Page, name: string) => pane(page).getByRole("heading", { name, exact: true });
const pageButton = (page: Page, name: string) => pane(page).getByRole("button", { name, exact: true });
const holders = (page: Page) => pane(page).getByRole("checkbox");
const holder = (page: Page, name: string) => pane(page).getByRole("checkbox", { name });

const person = (page: Page, name: string) => page.getByTestId("staff-member").filter({ hasText: name });
const tagsOf = (page: Page, name: string) => person(page, name).getByTestId("qualification-tag");
const personPart = (page: Page) => page.getByTestId("person-qualifications");
const personTags = (page: Page) => personPart(page).getByTestId("qualification-tag");
const picker = (page: Page) => page.getByTestId("person-qualifications-popover");
const option = (page: Page, name: string) => picker(page).getByRole("checkbox", { name });
const filterField = (page: Page) => picker(page).getByRole("searchbox", { name: "Filter qualifications" });

const requirements = (page: Page, postId: string) => page.getByTestId(`requirements-post-${postId}`);
const editor = (page: Page) => page.getByTestId("requirements-popover");
const level = (page: Page, qualification: string, name: string) =>
  editor(page).getByRole("radiogroup", { name: qualification }).getByRole("radio", { name });
const chips = (page: Page, postId: string, kind: "required" | "preferred") =>
  requirements(page, postId).locator(`[data-testid="requirement-chip"][data-level="${kind}"]`);

async function openPage(page: Page, name: string) {
  await row(page, name).click();
  await expect(heading(page, name)).toBeVisible();
}

async function openRename(page: Page, name: string) {
  await pageButton(page, `Rename qualification: ${name}`).click();
  return pane(page).getByRole("textbox", { name: `Rename qualification: ${name}` });
}

async function askDelete(page: Page, name: string) {
  await openPage(page, name);
  await pageButton(page, `Delete qualification: ${name}`).click();
  return pane(page).getByRole("group", { name: `Delete "${name}"?` });
}

async function openPicker(page: Page, name: string) {
  await person(page, name).click();
  await page.getByTestId("person-qualification-add").click();
  await expect(picker(page)).toBeVisible();
}

async function checkPeople(page: Page, [first, ...others]: string[]) {
  await person(page, first).click({ button: "right" });
  await page.getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: "Select" }).click();
  for (const name of others) await person(page, name).click();
}

// the radio itself is hidden behind its label
async function setLevel(page: Page, qualification: string, name: string) {
  await editor(page).getByRole("radiogroup", { name: qualification }).getByText(name, { exact: true }).click();
  await expect(level(page, qualification, name)).toBeChecked();
}

test.describe("the team's list", () => {
  test("empty: explains what to do, until the first one is added", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await expect(pane(page).getByTestId("qualifications-empty")).toContainText("No qualifications yet");
    await newName(pane(page)).fill(BARTENDER);
    await pageButton(page, "Add").click();
    await expect(row(page, BARTENDER)).toBeVisible();
    await expect(pane(page).getByTestId("qualifications-empty")).toBeHidden();
  });

  test("create: joins the end of the list and the field is ready for the next one", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await newName(pane(page)).fill("  Cashier ");
    await newName(pane(page)).press("Enter");
    await expect(rows(page)).toContainText(["Barista", "Driver", BARTENDER, "Cashier"]);
    await expect(row(page, "Cashier")).toBeVisible();
    await expect(newName(pane(page))).toHaveValue("");
    await expect(newName(pane(page))).toBeFocused();
  });

  test("create: an empty name is refused", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await newName(pane(page)).fill("   ");
    await pageButton(page, "Add").click();
    await expect(nameError(pane(page))).toHaveText("A name is required");
    await expect(rows(page)).toHaveCount(3);
  });

  test("create: a name that exists is refused, whatever the case, until it is changed", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await newName(pane(page)).fill(" bARISTA ");
    await pageButton(page, "Add").click();
    await expect(nameError(pane(page))).toHaveText("This qualification already exists");
    await expect(rows(page)).toHaveCount(3);
    await newName(pane(page)).fill("bARISTA 2");
    await expect(nameError(pane(page))).toBeHidden();
    await pageButton(page, "Add").click();
    await expect(rows(page)).toHaveCount(4);
  });

  test("create: 24 characters fit, 25 do not", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await newName(pane(page)).fill("א".repeat(25));
    await expect(nameError(pane(page))).toHaveText("Up to 24 characters");
    await pageButton(page, "Add").click();
    await expect(rows(page)).toHaveCount(3);
    await newName(pane(page)).fill("א".repeat(24));
    await expect(nameError(pane(page))).toBeHidden();
    await pageButton(page, "Add").click();
    await expect(row(page, "א".repeat(24))).toBeVisible();
  });

  test("each row says how many people and positions use it, in every roster", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await expect(rows(page)).toHaveText(["Barista1", "Driver2", `${BARTENDER}1`]);
    await expect(row(page, "Driver")).toHaveAccessibleDescription(/Staff:\s2 · Positions:\s0/);
    await expect(row(page, BARTENDER)).toHaveAccessibleDescription(/Staff:\s1 · Positions:\s2/);
  });

  test("info: explains what a qualification is on hover, a click keeps it open and another one hides it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await pageButton(page, "What is a qualification?").hover();
    await expect(page.getByTestId("qualifications-info-text")).toBeVisible();
    await pageButton(page, "What is a qualification?").click();
    await expect(page.getByTestId("qualifications-info-text")).toContainText("something teammates know how to do");
    await pageButton(page, "What is a qualification?").click();
    await expect(page.getByTestId("qualifications-info-text")).toBeHidden();
  });
});

test.describe("one qualification's page", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: team() });
  });

  test("rename: the new name shows in the list, on people and on positions", async ({ page }) => {
    await openPage(page, BARTENDER);
    const input = await openRename(page, BARTENDER);
    await input.fill("Bartender");
    await input.press("Enter");
    await expect(heading(page, "Bartender")).toBeVisible();
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Bartender"]);
    await expect(chips(page, "post-2", "required")).toHaveText(["Bartender"]);
    await pageButton(page, "Back to the list of qualifications").click();
    await expect(rows(page)).toContainText(["Barista", "Driver", "Bartender"]);
  });

  test("rename: Esc keeps the old name", async ({ page }) => {
    await openPage(page, "Driver");
    const input = await openRename(page, "Driver");
    await input.fill("Courier");
    await input.press("Escape");
    await expect(input).toBeHidden();
    await expect(heading(page, "Driver")).toBeVisible();
    await expect(tagsOf(page, "Liam")).toHaveText(["Driver"]);
  });

  test("rename: an empty or taken name is refused, and leaving the field then keeps the old one", async ({ page }) => {
    await openPage(page, "Driver");
    const input = await openRename(page, "Driver");
    await input.fill("");
    await input.press("Enter");
    await expect(nameError(pane(page))).toHaveText("A name is required");
    await input.fill("BARISTA");
    await input.press("Enter");
    await expect(nameError(pane(page))).toHaveText("This qualification already exists");
    await pane(page).getByTestId("qualification-staff-search").click();
    await expect(input).toBeHidden();
    await expect(heading(page, "Driver")).toBeVisible();
  });

  test("rename: leaving the field keeps a good name", async ({ page }) => {
    await openPage(page, "Driver");
    await (await openRename(page, "Driver")).fill("נהגת");
    await pane(page).getByTestId("qualification-staff-search").click();
    await expect(heading(page, "נהגת")).toBeVisible();
    await expect(tagsOf(page, "Liam")).toHaveText(["נהגת"]);
  });

  test("delete: says who loses it, then removes it from people and from every roster's positions", async ({ page, reloadApp }) => {
    const question = await askDelete(page, BARTENDER);
    await expect(question).toContainText("It will be removed from staff: 1 and from positions: 2");
    await question.getByRole("button", { name: "Delete" }).click();
    await expect(rows(page)).toContainText(["Barista", "Driver"]);
    await expect(rows(page)).toHaveCount(2);
    await expect(tagsOf(page, HEBREW_NAME)).toHaveCount(0);
    await expect(chips(page, "post-2", "required")).toHaveCount(0);
    await expect(chips(page, "post-2", "preferred")).toHaveText(["Barista"]);
    await reloadApp();
    await expect(rows(page)).toHaveCount(2);
    await page.getByRole("tab", { name: "Night" }).click();
    await expect(requirements(page, "roster-2-post-1")).toBeVisible();
    await expect(requirements(page, "roster-2-post-1").getByTestId("requirement-chip")).toHaveCount(0);
  });

  test("delete: cancel keeps it", async ({ page }) => {
    const question = await askDelete(page, BARTENDER);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    await expect(heading(page, BARTENDER)).toBeVisible();
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText([BARTENDER]);
  });

  test("members: ticking gives it to a person, unticking takes it away", async ({ page }) => {
    await openPage(page, "Barista");
    await expect(holder(page, "Emma")).toBeChecked();
    await expect(holder(page, HEBREW_NAME)).not.toBeChecked();
    await holder(page, HEBREW_NAME).click();
    await expect(holder(page, HEBREW_NAME)).toBeChecked();
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Barista", BARTENDER]);
    await holder(page, "Emma").click();
    await expect(holder(page, "Emma")).not.toBeChecked();
    await expect(tagsOf(page, "Emma")).toHaveText(["Driver"]);
  });

  test("members: those who hold it come first, and stay in place while ticking", async ({ page }) => {
    await openPage(page, BARTENDER);
    const order = [HEBREW_NAME, "Emma", "Liam", "Olivia"];
    await expect(holders(page)).toContainText(order);
    await holder(page, "Olivia").click();
    await expect(holder(page, "Olivia")).toBeChecked();
    await expect(holders(page)).toContainText(order);
  });

  test("members: search narrows the list and says when nobody matches", async ({ page }) => {
    await openPage(page, "Barista");
    const search = pane(page).getByTestId("qualification-staff-search");
    await search.fill("LI");
    await expect(holders(page)).toHaveCount(2);
    await expect(holders(page)).toContainText(["Liam", "Olivia"]);
    await search.fill("נועה");
    await expect(holders(page)).toHaveCount(1);
    await holder(page, HEBREW_NAME).click();
    await search.fill("nobody");
    await expect(holders(page)).toHaveCount(0);
    await expect(pane(page).getByTestId("qualification-staff-none")).toBeVisible();
    await search.fill("");
    await expect(holders(page)).toHaveCount(4);
    await expect(holder(page, HEBREW_NAME)).toBeChecked();
  });
});

test("a qualification's page without any staff says so", async ({ page, openApp }) => {
  await openApp({ seed: seedRoster({ qualifications: ["Driver"], staff: [], posts: ["Kitchen"] }) });
  await openPage(page, "Driver");
  await expect(pane(page)).toContainText("No staff yet");
});

test.describe("on a person", () => {
  test("give: ticking it adds a tag and opens the positions that need it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Emma");
    await expect(page.getByTestId("availability-post-locked")).toContainText(`Needs: ${BARTENDER}`);
    await expect(option(page, "Driver")).toBeChecked();
    await option(page, BARTENDER).click();
    await expect(option(page, BARTENDER)).toBeChecked();
    await expect(personTags(page)).toHaveText(["Barista", "Driver", BARTENDER]);
    await expect(page.getByTestId("availability-post-locked")).toBeHidden();
  });

  test("remove: the tag's x, or unticking it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Emma");
    await option(page, "Driver").click();
    await expect(personTags(page)).toHaveText(["Barista"]);
    await page.keyboard.press("Escape");
    await expect(picker(page)).toBeHidden();
    await personPart(page).getByRole("button", { name: "Remove qualification: Barista" }).click();
    await expect(personTags(page)).toHaveCount(0);
    await expect(tagsOf(page, "Emma")).toHaveCount(0);
  });

  test("the row menu opens the same choice", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await person(page, HEBREW_NAME).click({ button: "right" });
    await page.getByRole("menu", { name: "Staff actions" }).getByRole("menuitem", { name: "Qualifications…" }).click();
    await expect(picker(page).getByRole("heading")).toHaveText(`Qualifications: ${HEBREW_NAME}`);
    await option(page, "Driver").click();
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Driver", BARTENDER]);
  });

  test("the filter narrows the choice, and Enter ticks the exact match", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Olivia");
    await filterField(page).fill("BAR");
    await expect(picker(page).getByRole("checkbox")).toHaveText(["Barista"]);
    await filterField(page).fill("barista");
    await filterField(page).press("Enter");
    await expect(tagsOf(page, "Olivia")).toHaveText(["Barista"]);
  });

  test("a name the filter does not find can be created, and is given at once", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Olivia");
    await filterField(page).fill("טבחית");
    await picker(page).getByRole("button", { name: 'Create new qualification: "טבחית"' }).click();
    await expect(option(page, "טבחית")).toBeChecked();
    await expect(personTags(page)).toHaveText(["טבחית"]);
    await expect(row(page, "טבחית")).toBeVisible();
  });

  test("New qualification in the picker: Esc leaves only the form, Add creates and gives it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Olivia");
    await picker(page).getByRole("button", { name: "New qualification" }).click();
    await newName(picker(page)).press("Escape");
    await expect(newName(picker(page))).toBeHidden();
    await expect(picker(page)).toBeVisible();
    await picker(page).getByRole("button", { name: "New qualification" }).click();
    await newName(picker(page)).fill("Driver");
    await picker(page).getByRole("button", { name: "Add" }).click();
    await expect(nameError(picker(page))).toHaveText("This qualification already exists");
    await newName(picker(page)).fill("Cashier");
    await picker(page).getByRole("button", { name: "Add" }).click();
    await expect(option(page, "Cashier")).toBeChecked();
    await expect(personTags(page)).toHaveText(["Cashier"]);
  });

  test("a team without qualifications: the picker starts with the form for the first one", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await openPicker(page, "Liam");
    await expect(picker(page)).toContainText("The team has no qualifications yet");
    await newName(picker(page)).fill("Driver");
    await newName(picker(page)).press("Enter");
    await expect(tagsOf(page, "Liam")).toHaveText(["Driver"]);
  });

  test("more than two: the row shows two and how many more", async ({ page, openApp }) => {
    await openApp({
      seed: seedRoster({
        qualifications: ["Barista", "Driver", BARTENDER, "Cashier"],
        staff: [{ name: "Emma", qualifications: ["Barista", "Driver", BARTENDER, "Cashier"] }],
        posts: ["Kitchen"],
      }),
    });
    await expect(tagsOf(page, "Emma")).toHaveText(["Barista", "Driver"]);
    await expect(person(page, "Emma").getByRole("img", { name: `${BARTENDER}, Cashier` })).toHaveText("+2");
  });
});

test.describe("on several people", () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ seed: team() });
  });

  test("from the selection bar: one click gives it to all of them, the next takes it from all", async ({ page }) => {
    await checkPeople(page, ["Emma", "Olivia"]);
    await page.getByTestId("bulk-text-line").getByRole("button", { name: "Qualifications…" }).click();
    await expect(picker(page).getByRole("heading")).toHaveText("Qualifications for teammates: 2");
    await expect(option(page, "Driver")).toHaveAttribute("aria-checked", "mixed");
    await expect(option(page, "Driver")).toContainText("1/2");
    await option(page, "Driver").click();
    await expect(option(page, "Driver")).toBeChecked();
    await expect(tagsOf(page, "Emma")).toHaveText(["Barista", "Driver"]);
    await expect(tagsOf(page, "Olivia")).toHaveText(["Driver"]);
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText([BARTENDER]);
    await option(page, "Driver").click();
    await expect(option(page, "Driver")).toContainText("0/2");
    await expect(tagsOf(page, "Emma")).toHaveText(["Barista"]);
    await expect(tagsOf(page, "Olivia")).toHaveCount(0);
  });

  test("in their pane: a tag counts who holds it, gives it to the rest, and its x removes it", async ({ page }) => {
    await person(page, "Emma").click();
    await person(page, HEBREW_NAME).click({ modifiers: ["ControlOrMeta"] });
    await expect(personTags(page)).toHaveText(["Barista1/2", "Driver1/2", `${BARTENDER}1/2`]);
    await personTags(page).getByRole("button", { name: /^Barista/ }).click();
    await expect(personTags(page)).toHaveText(["Barista2/2", "Driver1/2", `${BARTENDER}1/2`]);
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Barista", BARTENDER]);
    await personPart(page).getByRole("button", { name: "Remove qualification: Barista" }).click();
    await expect(personTags(page)).toHaveText(["Driver1/2", `${BARTENDER}1/2`]);
    await expect(tagsOf(page, "Emma")).toHaveText(["Driver"]);
  });
});

test.describe("what a position requires", () => {
  test("Required, Preferred and No: each marks the position", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await requirements(page, "post-1").click();
    await expect(editor(page).getByRole("heading")).toHaveText("Requirements: Kitchen");
    await expect(level(page, "Driver", "No")).toBeChecked();
    await setLevel(page, "Driver", "Required");
    await setLevel(page, BARTENDER, "Preferred");
    await expect(chips(page, "post-1", "required")).toHaveText(["Driver"]);
    await expect(chips(page, "post-1", "preferred")).toHaveText([BARTENDER]);
    await setLevel(page, "Driver", "Preferred");
    await expect(chips(page, "post-1", "required")).toHaveCount(0);
    await expect(chips(page, "post-1", "preferred")).toHaveText(["Driver", BARTENDER]);
    await setLevel(page, "Driver", "No");
    await setLevel(page, BARTENDER, "No");
    await expect(requirements(page, "post-1").getByTestId("requirement-chip")).toHaveCount(0);
    await expect(requirements(page, "post-1")).toHaveAccessibleName("Requirements: Kitchen");
  });

  test("opens on what the position requires now, also from its menu", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await page.locator('[data-pos-id="post-2"]').getByText("Bar", { exact: true }).click({ button: "right" });
    await page.getByRole("menu", { name: "Post actions" }).getByRole("menuitem", { name: "Requirements…" }).click();
    await expect(level(page, BARTENDER, "Required")).toBeChecked();
    await expect(level(page, "Barista", "Preferred")).toBeChecked();
    await expect(level(page, "Driver", "No")).toBeChecked();
  });

  test("a new qualification can be created there, and starts at No", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await requirements(page, "post-1").click();
    await expect(editor(page)).toContainText("No qualifications yet");
    await editor(page).getByRole("button", { name: "New qualification" }).click();
    await newName(editor(page)).fill("טבחית");
    await newName(editor(page)).press("Enter");
    await expect(level(page, "טבחית", "No")).toBeChecked();
    await setLevel(page, "טבחית", "Required");
    await expect(chips(page, "post-1", "required")).toHaveText(["טבחית"]);
    await expect(row(page, "טבחית")).toBeVisible();
  });

  test("grouped by time: every shift marks how many requirements the position has", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await page.getByRole("button", { name: "Group by time" }).click();
    const marks = requirements(page, "post-2").getByTestId("requirement-marker");
    await expect(marks).toHaveText(["2", "2"]);
    await expect(marks.first()).toHaveAccessibleName(`Required: ${BARTENDER} · Preferred: Barista`);
    await expect(requirements(page, "post-1").getByTestId("requirement-marker")).toHaveCount(0);
  });
});

test("created, given and required qualifications survive a reload", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: nobodyQualified() });
  await newName(pane(page)).fill("טבחית");
  await newName(pane(page)).press("Enter");
  await openPage(page, "טבחית");
  await holder(page, "Liam").click();
  await requirements(page, "post-1").click();
  await setLevel(page, "טבחית", "Required");
  await page.keyboard.press("Escape");
  await reloadApp();
  await expect(rows(page)).toHaveText(["טבחית1"]);
  await expect(tagsOf(page, "Liam")).toHaveText(["טבחית"]);
  await expect(chips(page, "post-1", "required")).toHaveText(["טבחית"]);
});
