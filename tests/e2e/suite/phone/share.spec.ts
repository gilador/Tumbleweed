import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Download, Page } from "@playwright/test";
import { expect, sharedFiles, sheetsAsked, stubShareSheet, test } from "../fixtures";
import { HEBREW_NAME, seedRoster, solvableRoster, solvableWeek } from "../seeds";

const pdfParse: (data: Buffer) => Promise<{ text: string }> = createRequire(import.meta.url)("pdf-parse");

const KITCHEN = "מטבח";

const oneDay = () =>
  seedRoster({
    name: "Weekend",
    staff: ["Emma", "Liam", "Olivia", HEBREW_NAME],
    posts: [KITCHEN, "Bar"],
    assignments: { [KITCHEN]: ["Emma", "Liam"], Bar: ["Olivia", HEBREW_NAME] },
  });

const twoRosters = () =>
  solvableRoster({
    name: "Morning",
    assignments: { Kitchen: ["Emma", "Liam"] },
    rosters: [
      { name: "Evening", posts: ["Door"], startTime: "16:00", endTime: "22:00", assignments: { Door: ["Olivia", "Emma"] } },
      { name: "Night", posts: ["Gate"] },
    ],
  });

const onIphone = () => test.info().project.name === "suite-phone-safari-share";
const dialog = (page: Page) => page.getByRole("dialog", { name: "Share Schedule" });
const action = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const roster = (page: Page, name: string) => dialog(page).getByRole("checkbox", { name });
const staffList = (page: Page) => dialog(page).getByTestId("share-staff");

async function openShare(page: Page) {
  await page.getByRole("button", { name: "Share Schedule" }).click();
  await expect(dialog(page)).toBeVisible();
}

async function expectExportsDisabled(page: Page) {
  for (const name of ["Download PDF", "Print", "WhatsApp"]) await expect(action(page, name)).toBeDisabled();
}

const textOf = async (download: Download) => (await pdfParse(await readFile(await download.path()))).text;

async function downloadFrom(page: Page, button: string) {
  const waiting = page.waitForEvent("download");
  await action(page, button).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), text: await textOf(download) };
}

async function sharedPdfs(page: Page) {
  const files = await sharedFiles(page);
  return Promise.all(files.map(async ({ name, type, data }) => ({ name, type, text: (await pdfParse(data)).text })));
}

/** Download PDF saves the file, and on an iPhone, where Safari cannot save a PDF, hands it to the share sheet. */
async function savePdf(page: Page) {
  await stubShareSheet(page, "keep");
  if (!onIphone()) return downloadFrom(page, "Download PDF");
  await action(page, "Download PDF").click();
  const [file, ...others] = await sharedPdfs(page);
  expect(others).toEqual([]);
  expect(file.type).toBe("application/pdf");
  return file;
}

function downloadNames(page: Page) {
  const names: string[] = [];
  page.on("download", (download) => names.push(download.suggestedFilename()));
  return names;
}

/** The dialog is there, nothing was downloaded, the page was not left, and `button` can still share. */
async function expectDialogStillWorks(page: Page, button: string, downloads: string[]) {
  const asked = await sheetsAsked(page);
  await expect(dialog(page)).toBeVisible();
  await stubShareSheet(page, "keep");
  await action(page, button).click();
  expect((await sharedPdfs(page)).map((f) => f.name)).toEqual(["Weekend.pdf"]);
  await expect(dialog(page)).toBeHidden();
  expect(await sheetsAsked(page)).toBe(asked + 1);
  expect(downloads).toEqual([]);
}

/** The user closes the sheet that `button` opened: nothing else happens. */
async function expectClosedSheetEndsIt(page: Page, button: string) {
  const downloads = downloadNames(page);
  await stubShareSheet(page, "refuse");
  await openShare(page);
  await action(page, button).click();
  await expect.poll(() => sheetsAsked(page)).toBe(1);
  await expectDialogStillWorks(page, button, downloads);
}

/** `button` is pressed again while its sheet is open: the second press does nothing. */
async function expectSecondPressDoesNothing(page: Page, button: string) {
  const downloads = downloadNames(page);
  await stubShareSheet(page, "open");
  await openShare(page);
  await action(page, button).click();
  await expect.poll(() => sheetsAsked(page)).toBe(1);
  await action(page, button).click();
  await expect.poll(() => sheetsAsked(page)).toBe(2);
  await expectDialogStillWorks(page, button, downloads);
}

test.describe("the dialog", () => {
  test("without assignments every export is disabled", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await openShare(page);
    await expectExportsDisabled(page);
    await action(page, "Staff Member").click();
    await expect(staffList(page)).toHaveText("No assignments to share");
  });

  test("opens on the full roster, and closes with X", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    await expect(staffList(page)).toBeHidden();
    await expect(dialog(page).getByTestId("share-rosters")).toBeHidden();
    await action(page, "Close").click();
    await expect(dialog(page)).toBeHidden();
  });

  test("the phone's back button closes it and stays in the app", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    await page.goBack();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByRole("heading", { name: "Assignments" })).toBeVisible();
  });

  test("Staff Member lists only the people with shifts, and Full Roster hides them again", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
    await openShare(page);
    await action(page, "Staff Member").click();
    await expect(staffList(page).getByRole("button")).toHaveText(["Emma", HEBREW_NAME]);
    await action(page, "Full Roster").click();
    await expect(staffList(page)).toBeHidden();
  });

  test("several rosters: the open one is ticked, and one always stays ticked", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await expect(roster(page, "Morning")).toBeChecked();
    await expect(roster(page, "Night")).not.toBeChecked();
    await roster(page, "Morning").click();
    await expect(roster(page, "Morning")).toBeChecked();
    await roster(page, "Night").click();
    await expect(action(page, "Download PDF")).toBeEnabled();
    await roster(page, "Morning").click();
    await expect(roster(page, "Morning")).not.toBeChecked();
    await expectExportsDisabled(page);
  });
});

test.describe("Download PDF", () => {
  test("24H: named after the roster, each post with its people under the hours", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    const { name, text } = await savePdf(page);
    expect(name).toBe("Weekend.pdf");
    expect(text).toContain("08:00–12:0012:00–16:00");
    expect(text).toContain(`${KITCHEN}EmmaLiam`);
    expect(text).toContain(`BarOlivia${HEBREW_NAME}`);
    await expect(dialog(page)).toBeHidden();
  });

  test("7D: the dates are in the file name, and every day has its people", async ({ page, openApp }) => {
    await openApp({
      seed: solvableWeek({
        name: "May",
        assignments: { Kitchen: ["Emma", "Liam", "Emma", "Liam", "Emma", "Liam", "Olivia"], Bar: [HEBREW_NAME] },
      }),
    });
    await openShare(page);
    const { name, text } = await savePdf(page);
    expect(name).toBe("May — 03.05-09.05.pdf");
    expect(text).toContain("Sun 05/03Mon 05/04Tue 05/05Wed 05/06Thu 05/07Fri 05/08Sat 05/09");
    expect(text).toContain("KitchenEmmaLiamEmmaLiamEmmaLiamOlivia");
    expect(text).toContain(`Bar${HEBREW_NAME}`);
  });

  test("Staff Member: only that person's shifts, named after them", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    await action(page, "Staff Member").click();
    await staffList(page).getByRole("button", { name: HEBREW_NAME }).click();
    const { name, text } = await savePdf(page);
    expect(name).toBe(`${HEBREW_NAME}.pdf`);
    expect(text).toContain("Bar12:00-16:00");
    expect(text).not.toContain("08:00");
  });

  test("several rosters: one file each", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    const names = downloadNames(page);
    await stubShareSheet(page, "keep");
    await action(page, "Download PDF").click();
    if (onIphone()) {
      const files = await sharedPdfs(page);
      expect(files.map((f) => f.name)).toEqual(["Morning.pdf", "Evening.pdf"]);
      expect(files[0].text).toContain("KitchenEmmaLiam");
      expect(files[1].text).toContain("DoorOliviaEmma");
      await expect(dialog(page)).toBeHidden();
      expect(await sheetsAsked(page)).toBe(1);
      expect(names).toEqual([]);
    } else {
      await expect.poll(() => [...names].sort()).toEqual(["Evening.pdf", "Morning.pdf"]);
      expect(await sheetsAsked(page)).toBe(0);
    }
  });

  test("iPhone, the share sheet is closed without saving: the dialog stays open", async ({ page, openApp }) => {
    test.skip(!onIphone(), "Android downloads, without a share sheet");
    await openApp({ seed: oneDay() });
    await expectClosedSheetEndsIt(page, "Download PDF");
  });

  test("iPhone, pressed again while the share sheet is open: nothing more happens", async ({ page, openApp }) => {
    test.skip(!onIphone(), "Android downloads, without a share sheet");
    await openApp({ seed: oneDay() });
    await expectSecondPressDoesNothing(page, "Download PDF");
  });

  test("a phone without a share sheet: the PDF is downloaded", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await stubShareSheet(page, "missing");
    await openShare(page);
    expect((await downloadFrom(page, "Download PDF")).name).toBe("Weekend.pdf");
    await expect(dialog(page)).toBeHidden();
  });
});

test("Print opens a new window", async ({ page, openApp }) => {
  await openApp({ seed: oneDay() });
  await openShare(page);
  const popup = page.waitForEvent("popup");
  await action(page, "Print").click();
  await popup;
  await expect(dialog(page)).toBeHidden();
});

test.describe("WhatsApp", () => {
  test("hands the roster's PDF to the phone's share sheet", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await stubShareSheet(page, "keep");
    await openShare(page);
    await action(page, "WhatsApp").click();
    const files = await sharedPdfs(page);
    expect(files).toMatchObject([{ name: "Weekend.pdf", type: "application/pdf" }]);
    expect(files[0].text).toContain(`BarOlivia${HEBREW_NAME}`);
    await expect(dialog(page)).toBeHidden();
  });

  test("several rosters: shares a PDF of each", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await stubShareSheet(page, "keep");
    await openShare(page);
    await roster(page, "Evening").click();
    await action(page, "WhatsApp").click();
    expect((await sharedPdfs(page)).map((f) => f.name)).toEqual(["Morning.pdf", "Evening.pdf"]);
  });

  test("Staff Member: shares that person's PDF", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await stubShareSheet(page, "keep");
    await openShare(page);
    await action(page, "Staff Member").click();
    await staffList(page).getByRole("button", { name: "Liam" }).click();
    await action(page, "WhatsApp").click();
    const [file, ...others] = await sharedPdfs(page);
    expect(others).toEqual([]);
    expect(file.name).toBe("Liam.pdf");
    expect(file.text).toContain(`${KITCHEN}12:00-16:00`);
  });

  test("iPhone, the share sheet is closed without sharing: the dialog stays open", async ({ page, openApp }) => {
    test.skip(!onIphone(), "Android downloads the PDF instead");
    await openApp({ seed: oneDay() });
    await expectClosedSheetEndsIt(page, "WhatsApp");
  });

  test("iPhone, pressed again while the share sheet is open: nothing more happens", async ({ page, openApp }) => {
    test.skip(!onIphone(), "Android downloads the PDF instead");
    await openApp({ seed: oneDay() });
    await expectSecondPressDoesNothing(page, "WhatsApp");
  });

  test("Android, the share sheet is closed without sharing: the PDF is downloaded instead", async ({ page, openApp }) => {
    test.skip(onIphone(), "on an iPhone the dialog stays open");
    await openApp({ seed: oneDay() });
    await stubShareSheet(page, "refuse");
    await openShare(page);
    expect((await downloadFrom(page, "WhatsApp")).name).toBe("Weekend.pdf");
    await expect(dialog(page)).toBeHidden();
  });

  test("a phone without a share sheet: WhatsApp opens with the roster as text", async ({ page, openApp }) => {
    await page.context().route("https://wa.me/**", (route) => route.fulfill({ body: "" }));
    await openApp({ seed: oneDay() });
    await stubShareSheet(page, "missing");
    await openShare(page);
    const waiting = page.waitForEvent("popup");
    await action(page, "WhatsApp").click();
    const popup = await waiting;
    await popup.waitForURL(/^https:\/\/wa\.me\/\?text=/);
    expect(new URL(popup.url()).searchParams.get("text")).toContain(
      `12:00-16:00\n  ${KITCHEN}: Liam\n  Bar: ${HEBREW_NAME}`
    );
  });
});
