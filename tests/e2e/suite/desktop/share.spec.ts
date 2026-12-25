import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import type { Download, Page } from "@playwright/test";
import { expect, sharedFiles, sheetsAsked, stubShareSheet, test } from "../fixtures";
import { HEBREW_NAME, seedRoster, solvableRoster, solvableWeek } from "../seeds";

const pdfParse: (data: Buffer) => Promise<{ text: string; numpages: number }> = createRequire(import.meta.url)("pdf-parse");

const KITCHEN = "מטבח";

const oneDay = () =>
  seedRoster({
    name: "Weekend",
    staff: ["Emma", "Liam", "Olivia", HEBREW_NAME],
    posts: [KITCHEN, "Bar"],
    assignments: { [KITCHEN]: ["Emma", "Liam"], Bar: ["Olivia", HEBREW_NAME] },
  });

const oneWeek = () =>
  solvableWeek({
    name: "May",
    assignments: { Kitchen: ["Emma", "Liam", "Emma", "Liam", "Emma", "Liam", "Olivia"], Bar: [HEBREW_NAME] },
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

const shareButton = (page: Page) => page.getByRole("button", { name: "Share Schedule" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Share Schedule" });
const action = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true });
const roster = (page: Page, name: string) => dialog(page).getByRole("checkbox", { name });
const staffList = (page: Page) => dialog(page).getByTestId("share-staff");

async function openShare(page: Page) {
  await shareButton(page).click();
  await expect(dialog(page)).toBeVisible();
}

async function chooseStaff(page: Page, name: string) {
  await action(page, "Staff Member").click();
  await staffList(page).getByRole("button", { name }).click();
}

const parse = async (download: Download) => pdfParse(await readFile(await download.path()));

async function downloadPdf(page: Page, button = "Download PDF") {
  const waiting = page.waitForEvent("download");
  await action(page, button).click();
  const download = await waiting;
  return { name: download.suggestedFilename(), ...(await parse(download)) };
}

/** Downloads `count` files; their texts by file name. */
async function downloadPdfs(page: Page, count: number) {
  const downloads: Download[] = [];
  page.on("download", (download) => downloads.push(download));
  await action(page, "Download PDF").click();
  await expect.poll(() => downloads.length).toBe(count);
  return Object.fromEntries(
    await Promise.all(downloads.map(async (d) => [d.suggestedFilename(), (await parse(d)).text] as const))
  );
}

async function whatsAppText(page: Page) {
  await page.context().route("https://wa.me/**", (route) => route.fulfill({ body: "" }));
  const waiting = page.waitForEvent("popup");
  await action(page, "WhatsApp").click();
  const popup = await waiting;
  await popup.waitForURL(/^https:\/\/wa\.me\/\?text=/);
  return new URL(popup.url()).searchParams.get("text");
}

test.describe("the dialog", () => {
  test("without assignments there is nothing to share: the button is disabled", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster() });
    await expect(shareButton(page)).toBeDisabled();
  });

  test("opens on the full roster, and closes with X and with Esc", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    await expect(action(page, "Full Roster")).toBeVisible();
    await expect(staffList(page)).toBeHidden();
    await expect(dialog(page).getByTestId("share-rosters")).toBeHidden();
    await action(page, "Close").click();
    await expect(dialog(page)).toBeHidden();
    await openShare(page);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
  });

  test("Staff Member lists only the people with shifts, and Full Roster hides them again", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma", HEBREW_NAME] } }) });
    await openShare(page);
    await action(page, "Staff Member").click();
    await expect(staffList(page).getByRole("button")).toHaveText(["Emma", HEBREW_NAME]);
    await action(page, "Full Roster").click();
    await expect(staffList(page)).toBeHidden();
  });

  test("several rosters: the open one is ticked, and the last tick cannot be removed", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await expect(roster(page, "Morning")).toBeChecked();
    await expect(roster(page, "Evening")).not.toBeChecked();
    await roster(page, "Morning").click();
    await expect(roster(page, "Morning")).toBeChecked();
    await roster(page, "Evening").click();
    await roster(page, "Morning").click();
    await expect(roster(page, "Evening")).toBeChecked();
    await expect(roster(page, "Morning")).not.toBeChecked();
  });

  test("several rosters: the staff list follows the ticked rosters", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await action(page, "Staff Member").click();
    await expect(staffList(page).getByRole("button")).toHaveText(["Emma", "Liam"]);
    await roster(page, "Evening").click();
    await expect(staffList(page).getByRole("button")).toHaveText(["Emma", "Liam", "Olivia"]);
  });

  test("only a roster without assignments ticked: every export is disabled", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Night").click();
    await expect(action(page, "Download PDF")).toBeEnabled();
    await roster(page, "Morning").click();
    for (const name of ["Download PDF", "Print", "WhatsApp"]) await expect(action(page, name)).toBeDisabled();
    await action(page, "Staff Member").click();
    await expect(staffList(page)).toHaveText("No assignments to share");
  });

  test("the choices start over each time it opens", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    await action(page, "Staff Member").click();
    await action(page, "Close").click();
    await expect(dialog(page)).toBeHidden();
    await openShare(page);
    await expect(roster(page, "Evening")).not.toBeChecked();
    await expect(staffList(page)).toBeHidden();
  });
});

test.describe("Download PDF", () => {
  test("24H: named after the roster, each post with its people under the hours", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    const { name, text, numpages } = await downloadPdf(page);
    expect(name).toBe("Weekend.pdf");
    expect(numpages).toBe(1);
    expect(text).toContain("Weekend");
    expect(text).toContain("Post\n08:00–12:0012:00–16:00\n");
    expect(text).toContain(`${KITCHEN}EmmaLiam`);
    expect(text).toContain(`BarOlivia${HEBREW_NAME}`);
    await expect(dialog(page)).toBeHidden();
  });

  test("a roster without a name is called 'roster'", async ({ page, openApp }) => {
    await openApp({ seed: solvableRoster({ assignments: { Kitchen: ["Emma"] } }) });
    await openShare(page);
    const { name, text } = await downloadPdf(page);
    expect(name).toBe("roster.pdf");
    expect(text).toContain("Schedule");
  });

  test("7D: the dates are in the file name and the title, and every day has its people", async ({ page, openApp }) => {
    await openApp({ seed: oneWeek() });
    await openShare(page);
    const { name, text } = await downloadPdf(page);
    expect(name).toBe("May — 03.05-09.05.pdf");
    expect(text).toContain("May 03.05–09.05");
    expect(text).toContain("Sun 05/03Mon 05/04Tue 05/05Wed 05/06Thu 05/07Fri 05/08Sat 05/09");
    expect(text.match(/08:00–16:00/g)).toHaveLength(7);
    expect(text).toContain("KitchenEmmaLiamEmmaLiamEmmaLiamOlivia");
    expect(text).toContain(`Bar${HEBREW_NAME}`);
  });

  test("Staff Member, 24H: only that person's shifts, named after them", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    await chooseStaff(page, HEBREW_NAME);
    const { name, text } = await downloadPdf(page);
    expect(name).toBe(`${HEBREW_NAME}.pdf`);
    expect(text).toContain(HEBREW_NAME);
    expect(text).toContain("Bar12:00-16:00");
    expect(text).not.toContain(KITCHEN);
    expect(text).not.toContain("08:00");
  });

  test("Staff Member, 7D: the person's days", async ({ page, openApp }) => {
    await openApp({ seed: oneWeek() });
    await openShare(page);
    await chooseStaff(page, "Liam");
    const { name, text } = await downloadPdf(page);
    expect(name).toBe("Liam.pdf");
    expect(text.match(/\w{3} \d\d\/\d\dKitchen/g)).toEqual(["Mon 05/04Kitchen", "Wed 05/06Kitchen", "Fri 05/08Kitchen"]);
  });

  test("Staff Member, 7D: a day's last shift ends at the roster's end time", async ({ page, openApp }) => {
    await openApp({ seed: oneWeek() });
    await openShare(page);
    await chooseStaff(page, "Liam");
    const { text } = await downloadPdf(page);
    expect(text).toContain("Mon 05/04Kitchen08:00-16:00");
  });

  test.describe("west of Greenwich", () => {
    test.use({ timezoneId: "America/New_York" });

    test("7D: the file is named after the roster's own dates", async ({ page, openApp }) => {
      await openApp({ seed: oneWeek() });
      await openShare(page);
      expect((await downloadPdf(page)).name).toBe("May — 03.05-09.05.pdf");
    });
  });

  test("several rosters: one file each", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    const files = await downloadPdfs(page, 2);
    expect(Object.keys(files).sort()).toEqual(["Evening.pdf", "Morning.pdf"]);
    expect(files["Morning.pdf"]).toContain("KitchenEmmaLiam");
    expect(files["Morning.pdf"]).not.toContain("Door");
    expect(files["Evening.pdf"]).toContain("16:00–19:0019:00–22:00");
    expect(files["Evening.pdf"]).toContain("DoorOliviaEmma");
  });

  test("several rosters, Staff Member: one file with a part for each roster", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    await chooseStaff(page, "Emma");
    const { name, text } = await downloadPdf(page);
    expect(name).toBe("Emma.pdf");
    expect(text).toMatch(/Morning[^]*Kitchen08:00-12:00[^]*Evening[^]*Door19:00-22:00/);
  });

  test("in Hebrew: the headings are Hebrew, and names keep their letters in order", async ({ page, openApp }) => {
    await openApp({ seed: oneDay(), language: "he" });
    await page.getByRole("button", { name: "שיתוף לוח משמרות" }).click();
    const waiting = page.waitForEvent("download");
    await page.getByRole("dialog").getByRole("button", { name: "הורד PDF" }).click();
    const { text } = await parse(await waiting);
    expect(text).toContain("עמדה\n08:00–12:0012:00–16:00\n");
    expect(text).toContain(`${KITCHEN}EmmaLiam`);
    expect(text).toContain(`BarOlivia${HEBREW_NAME}`);
  });
});

// An iPad held sideways gets this layout, and its Safari sends the Mac's user agent.
test.describe("Download PDF on an iPad", () => {
  test.beforeEach(async ({ context }) => {
    test.skip(test.info().project.name !== "suite-desktop-safari-share", "Safari only");
    await context.addInitScript(() => Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 5 }));
  });

  /** Presses Download PDF; the files the share sheet got, once the dialog has closed with nothing downloaded. */
  async function sharePdfs(page: Page) {
    const downloads: Download[] = [];
    page.on("download", (download) => downloads.push(download));
    await stubShareSheet(page, "keep");
    await action(page, "Download PDF").click();
    const files = await sharedFiles(page);
    await expect(dialog(page)).toBeHidden();
    expect(await sheetsAsked(page)).toBe(1);
    expect(downloads).toEqual([]);
    return Promise.all(files.map(async ({ name, type, data }) => ({ name, type, text: (await pdfParse(data)).text })));
  }

  test("one roster: the share sheet gets its PDF", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await openShare(page);
    const files = await sharePdfs(page);
    expect(files).toMatchObject([{ name: "Weekend.pdf", type: "application/pdf" }]);
    expect(files[0].text).toContain(`BarOlivia${HEBREW_NAME}`);
  });

  test("several rosters: the share sheet gets a PDF of each, in order", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    const files = await sharePdfs(page);
    expect(files.map((f) => f.name)).toEqual(["Morning.pdf", "Evening.pdf"]);
    expect(files[0].text).toContain("KitchenEmmaLiam");
    expect(files[1].text).toContain("DoorOliviaEmma");
  });
});

test("Print opens the PDF in a new window", async ({ page, openApp }) => {
  await openApp({ seed: oneDay() });
  await openShare(page);
  // the headless browser has no PDF viewer, so the new window's own address stays empty
  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = (url, ...rest) => {
      document.documentElement.dataset.opened = String(url);
      return open(url, ...rest);
    };
  });
  const popup = page.waitForEvent("popup");
  await action(page, "Print").click();
  await popup;
  await expect(dialog(page)).toBeHidden();
  const { type, bytes } = await page.evaluate(async () => {
    const blob = await (await fetch(document.documentElement.dataset.opened ?? "")).blob();
    return { type: blob.type, bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
  });
  expect(type).toBe("application/pdf");
  expect((await pdfParse(Buffer.from(bytes))).text).toContain(`${KITCHEN}EmmaLiam`);
});

test("the browser's own print of a week: every shift ends at the roster's end time", async ({ page, openApp }) => {
  await openApp({ seed: oneWeek() });
  await page.emulateMedia({ media: "print" });
  const print = page.locator("#print-view");
  await expect(print).toBeVisible();
  await expect(print.getByRole("heading")).toHaveCount(7);
  await expect(print.locator("th span")).toHaveText(Array<string>(7).fill("08:00-16:00"));
});

test.describe("WhatsApp", () => {
  test("24H: the message lists who is where, hour by hour", async ({ page, openApp }) => {
    await openApp({ seed: oneDay() });
    await page.clock.setFixedTime(new Date("2026-05-04T10:00:00"));
    await openShare(page);
    expect(await whatsAppText(page)).toBe(
      [
        "Shift Schedule — 04/05/2026",
        "",
        "08:00-12:00",
        `  ${KITCHEN}: Emma`,
        "  Bar: Olivia",
        "",
        "12:00-16:00",
        `  ${KITCHEN}: Liam`,
        `  Bar: ${HEBREW_NAME}`,
      ].join("\n")
    );
    await expect(dialog(page)).toBeHidden();
  });

  test("7D: the message goes day by day", async ({ page, openApp }) => {
    await openApp({ seed: oneWeek() });
    await openShare(page);
    const text = await whatsAppText(page);
    expect(text).toContain(`Sun 05/03\n  08:00-16:00\n    Kitchen: Emma\n    Bar: ${HEBREW_NAME}\n`);
    expect(text).toContain("Sat 05/09\n  08:00-16:00\n    Kitchen: Olivia");
  });

  test("several rosters: one message with all of them", async ({ page, openApp }) => {
    await openApp({ seed: twoRosters() });
    await openShare(page);
    await roster(page, "Evening").click();
    const text = await whatsAppText(page);
    expect(text).toContain("Kitchen: Emma");
    expect(text).toContain("16:00-19:00\n  Door: Olivia");
  });
});
