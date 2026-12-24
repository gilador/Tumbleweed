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
  });

const nobodyQualified = () => seedRoster({ staff: ["Emma", "Liam", "Olivia", HEBREW_NAME], posts: ["Kitchen", "Bar"] });

const openTab = (page: Page, name: "Posts" | "Staff" | "Qualifications") =>
  page.getByRole("navigation").getByRole("button", { name }).click();

const tab = (page: Page) => page.getByTestId("qualifications-tab");
const rows = (page: Page) => tab(page).getByTestId(/^qualification-row-/);
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const newName = (scope: Locator) => scope.getByRole("textbox", { name: "New qualification" });
const add = (scope: Locator) => scope.getByRole("button", { name: "Add", exact: true });
const nameError = (scope: Locator) => scope.getByTestId("qualification-name-error");
const heading = (page: Page, name: string) => tab(page).getByRole("heading", { name, exact: true });
const pageButton = (page: Page, name: string) => tab(page).getByRole("button", { name, exact: true });
const holders = (page: Page) => tab(page).getByRole("checkbox");
const holder = (page: Page, name: string) => tab(page).getByRole("checkbox", { name });
const backToList = (page: Page) => pageButton(page, "Back to the list of qualifications").click();

const person = (page: Page, name: string) => page.locator("[data-staff-row-id]").filter({ hasText: name });
const tagsOf = (page: Page, name: string) => person(page, name).getByTestId("qualification-tag");
const personPart = (page: Page) => page.getByTestId("person-qualifications");
const personTags = (page: Page) => personPart(page).getByTestId("qualification-tag");

const sheet = (page: Page) => page.getByTestId("bottom-sheet");
const option = (page: Page, name: string) => sheet(page).getByRole("checkbox", { name });
const filterField = (page: Page) => sheet(page).getByRole("searchbox", { name: "Filter qualifications" });
const closeSheet = (page: Page) => sheet(page).getByRole("button", { name: "Close" }).click();

const post = (page: Page, postId: string) => page.getByTestId(`post-requirements-${postId}`);
const chips = (page: Page, postId: string) => post(page, postId).getByTestId("requirement-chip");
const level = (page: Page, qualification: string, name: string) =>
  sheet(page).getByRole("radiogroup", { name: qualification }).getByRole("radio", { name });

async function openPage(page: Page, name: string) {
  await row(page, name).click();
  await expect(heading(page, name)).toBeVisible();
}

async function openRename(page: Page, name: string) {
  await openPage(page, name);
  await pageButton(page, `Rename qualification: ${name}`).click();
  return tab(page).getByRole("textbox", { name: `Rename qualification: ${name}` });
}

async function askDelete(page: Page, name: string) {
  await openPage(page, name);
  await pageButton(page, `Delete qualification: ${name}`).click();
  return tab(page).getByRole("group", { name: `Delete "${name}"?` });
}

async function openPicker(page: Page, name: string) {
  await openTab(page, "Staff");
  await person(page, name).getByText(name).click();
  await page.getByTestId("person-qualification-add").click();
  await expect(sheet(page).getByRole("heading")).toHaveText(`Qualifications: ${name}`);
}

// the radio itself is hidden behind its label
async function setLevel(page: Page, qualification: string, name: string) {
  await sheet(page).getByRole("radiogroup", { name: qualification }).locator("label", { hasText: name }).click();
  await expect(level(page, qualification, name)).toBeChecked();
}

test.describe("the team's list", () => {
  test("empty: explains what to do, until the first one is added", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await openTab(page, "Qualifications");
    await expect(tab(page).getByTestId("qualifications-empty")).toContainText("No qualifications yet");
    await newName(tab(page)).fill(BARTENDER);
    await add(tab(page)).click();
    await expect(rows(page)).toContainText([BARTENDER]);
    await expect(tab(page).getByTestId("qualifications-empty")).toBeHidden();
  });

  test("create: joins the end of the list and the field is empty again", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Qualifications");
    await newName(tab(page)).fill("Cashier");
    await add(tab(page)).click();
    await expect(rows(page)).toContainText(["Barista", "Driver", BARTENDER, "Cashier"]);
    await expect(newName(tab(page))).toHaveValue("");
  });

  test("create: empty, existing and too long names are refused", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Qualifications");
    await add(tab(page)).click();
    await expect(nameError(tab(page))).toHaveText("A name is required");
    await newName(tab(page)).fill("bARISTA ");
    await expect(nameError(tab(page))).toBeHidden();
    await add(tab(page)).click();
    await expect(nameError(tab(page))).toHaveText("This qualification already exists");
    await newName(tab(page)).fill("א".repeat(25));
    await expect(nameError(tab(page))).toHaveText("Up to 24 characters");
    await add(tab(page)).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test("each row says how many people and positions use it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Qualifications");
    await expect(row(page, "Driver")).toContainText(/Staff:\s2 · Positions:\s0/);
    await expect(row(page, BARTENDER)).toContainText(/Staff:\s1 · Positions:\s1/);
  });

  test("info: a tap explains what a qualification is, another one hides it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Qualifications");
    await pageButton(page, "What is a qualification?").tap();
    await expect(page.getByTestId("qualifications-info-text")).toContainText("something teammates know how to do");
    await pageButton(page, "What is a qualification?").tap();
    await expect(page.getByTestId("qualifications-info-text")).toBeHidden();
  });
});

test.describe("one qualification's page", () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Qualifications");
  });

  test("rename: the new name shows in the list, on people and on positions", async ({ page }) => {
    const input = await openRename(page, BARTENDER);
    await input.fill("Bartender");
    await input.press("Enter");
    await expect(heading(page, "Bartender")).toBeVisible();
    await backToList(page);
    await expect(rows(page)).toContainText(["Barista", "Driver", "Bartender"]);
    await openTab(page, "Staff");
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Bartender"]);
    await openTab(page, "Posts");
    await expect(chips(page, "post-2")).toHaveText(["Bartender· Required", "Barista· Preferred"]);
  });

  test("rename: a taken name is refused, and leaving the field then keeps the old one", async ({ page }) => {
    const input = await openRename(page, "Driver");
    await input.fill("BARISTA");
    await input.press("Enter");
    await expect(nameError(tab(page))).toHaveText("This qualification already exists");
    await tab(page).getByTestId("qualification-staff-search").click();
    await expect(input).toBeHidden();
    await expect(heading(page, "Driver")).toBeVisible();
  });

  test("delete: says who loses it, then removes it from people and positions", async ({ page }) => {
    const question = await askDelete(page, BARTENDER);
    await expect(question).toContainText("It will be removed from staff: 1 and from positions: 1");
    await question.getByRole("button", { name: "Delete" }).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page)).toContainText(["Barista", "Driver"]);
    await openTab(page, "Staff");
    await expect(person(page, HEBREW_NAME)).toBeVisible();
    await expect(tagsOf(page, HEBREW_NAME)).toHaveCount(0);
    await openTab(page, "Posts");
    await expect(chips(page, "post-2")).toHaveText(["Barista· Preferred"]);
  });

  test("delete: cancel keeps it", async ({ page }) => {
    const question = await askDelete(page, BARTENDER);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    await backToList(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(row(page, BARTENDER)).toContainText(/Staff:\s1/);
  });

  test("members: ticking gives it to a person, unticking takes it away", async ({ page }) => {
    await openPage(page, "Barista");
    await expect(holder(page, "Emma")).toBeChecked();
    await holder(page, HEBREW_NAME).click();
    await expect(holder(page, HEBREW_NAME)).toBeChecked();
    await holder(page, "Emma").click();
    await expect(holder(page, "Emma")).not.toBeChecked();
    await openTab(page, "Staff");
    await expect(tagsOf(page, HEBREW_NAME)).toHaveText(["Barista", BARTENDER]);
    await expect(tagsOf(page, "Emma")).toHaveText(["Driver"]);
  });

  test("members: search narrows the list and says when nobody matches", async ({ page }) => {
    await openPage(page, "Barista");
    const search = tab(page).getByTestId("qualification-staff-search");
    await search.fill("נועה");
    await expect(holders(page)).toHaveCount(1);
    await expect(holder(page, HEBREW_NAME)).toBeVisible();
    await search.fill("nobody");
    await expect(holders(page)).toHaveCount(0);
    await expect(tab(page).getByTestId("qualification-staff-none")).toBeVisible();
    await search.fill("");
    await expect(holders(page)).toHaveCount(4);
  });
});

test.describe("on a person", () => {
  test("give: ticking it adds a tag and opens the positions that need it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Emma");
    await expect(page.getByTestId("availability-post-locked")).toContainText(`Needs: ${BARTENDER}`);
    await expect(option(page, "Driver")).toBeChecked();
    await option(page, BARTENDER).click();
    await expect(option(page, BARTENDER)).toBeChecked();
    await closeSheet(page);
    await expect(personTags(page)).toHaveText(["Barista", "Driver", BARTENDER]);
    await expect(page.getByTestId("availability-post-locked")).toBeHidden();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(tagsOf(page, "Emma")).toHaveText(["Barista", "Driver"]);
    await expect(person(page, "Emma").getByRole("img", { name: BARTENDER })).toHaveText("+1");
  });

  test("remove: the tag's x, or unticking it", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Emma");
    await option(page, "Driver").click();
    await expect(option(page, "Driver")).not.toBeChecked();
    await closeSheet(page);
    await expect(personTags(page)).toHaveText(["Barista"]);
    await personPart(page).getByRole("button", { name: "Remove qualification: Barista" }).click();
    await expect(personTags(page)).toHaveCount(0);
  });

  test("a name the filter does not find can be created, and is given at once", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openPicker(page, "Olivia");
    await filterField(page).fill("bar");
    await expect(sheet(page).getByRole("checkbox")).toHaveText(["Barista"]);
    await filterField(page).fill("טבחית");
    await sheet(page).getByRole("button", { name: 'Create new qualification: "טבחית"' }).click();
    await expect(option(page, "טבחית")).toBeChecked();
    await closeSheet(page);
    await expect(personTags(page)).toHaveText(["טבחית"]);
  });

  test("a team without qualifications: the sheet starts with the form for the first one", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await openPicker(page, HEBREW_NAME);
    await expect(sheet(page)).toContainText("The team has no qualifications yet");
    await newName(sheet(page)).fill("Driver");
    await add(sheet(page)).click();
    await expect(option(page, "Driver")).toBeChecked();
    await closeSheet(page);
    await expect(personTags(page)).toHaveText(["Driver"]);
  });
});

test.describe("what a position requires", () => {
  test("Required, Preferred and No: each marks the position", async ({ page, openApp }) => {
    await openApp({ seed: team() });
    await openTab(page, "Posts");
    await post(page, "post-1").click();
    await expect(sheet(page).getByRole("heading")).toHaveText("Requirements: Kitchen");
    await expect(level(page, "Driver", "No")).toBeChecked();
    await setLevel(page, "Driver", "Required");
    await setLevel(page, BARTENDER, "Preferred");
    await closeSheet(page);
    await expect(chips(page, "post-1")).toHaveText(["Driver· Required", `${BARTENDER}· Preferred`]);
    await post(page, "post-1").click();
    await expect(level(page, "Driver", "Required")).toBeChecked();
    await setLevel(page, "Driver", "No");
    await setLevel(page, BARTENDER, "No");
    await closeSheet(page);
    await expect(sheet(page)).toBeHidden();
    await expect(chips(page, "post-1")).toHaveCount(0);
    await expect(post(page, "post-1")).toHaveText("KitchenRequirements");
  });

  test("a new qualification can be created there, and starts at No", async ({ page, openApp }) => {
    await openApp({ seed: nobodyQualified() });
    await openTab(page, "Posts");
    await post(page, "post-1").click();
    await expect(sheet(page)).toContainText("No qualifications yet");
    await sheet(page).getByRole("button", { name: "New qualification" }).click();
    await newName(sheet(page)).fill("טבחית");
    await add(sheet(page)).click();
    await expect(level(page, "טבחית", "No")).toBeChecked();
    await setLevel(page, "טבחית", "Required");
    await closeSheet(page);
    await expect(chips(page, "post-1")).toHaveText(["טבחית· Required"]);
  });
});

test("created, given and required qualifications survive a reload", async ({ page, openApp, reloadApp }) => {
  await openApp({ seed: nobodyQualified() });
  await openTab(page, "Qualifications");
  await newName(tab(page)).fill("טבחית");
  await add(tab(page)).click();
  await openPage(page, "טבחית");
  await holder(page, "Liam").click();
  await openTab(page, "Posts");
  await post(page, "post-1").click();
  await setLevel(page, "טבחית", "Required");
  await closeSheet(page);
  await reloadApp();
  await openTab(page, "Qualifications");
  await expect(rows(page)).toHaveText([/^טבחיתStaff:\s1 · Positions:\s1$/]);
  await openTab(page, "Staff");
  await expect(tagsOf(page, "Liam")).toHaveText(["טבחית"]);
  await openTab(page, "Posts");
  await expect(chips(page, "post-1")).toHaveText(["טבחית· Required"]);
});
