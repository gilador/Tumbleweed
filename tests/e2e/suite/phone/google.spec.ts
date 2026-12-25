import type { Locator, Page } from "@playwright/test";
import { eventually, expect, returnToTab, SECOND_USER, test, USER, waitForSignIn } from "../google";
import { solvableRoster } from "../seeds";

const DISMISSED = "tumbleweed-drive-connect-dismissed";
const RECORDS = "tumbleweed-drive-sync-records";

const dialog = (page: Page, name: string) => page.getByRole("dialog", { name });
const answer = (page: Page, title: string, choice: string) =>
  dialog(page, title).getByRole("button", { name: choice }).click();
const notice = (page: Page) => page.getByTestId("drive-notice");
const pendingDot = (page: Page) => page.getByTestId("drive-pending-dot");
const pendingItemDot = (page: Page) =>
  page.getByRole("button", { name: "Sign in with Google" }).getByTestId("drive-pending-dot-item");
const userMenu = (page: Page) => page.getByRole("button", { name: "User menu" });
const syncButton = (page: Page) => page.getByRole("button", { name: "Sync status" });
const shift = (page: Page, hours: string, name: string) =>
  page.getByRole("button", { name: new RegExp(`${hours}.*${name}`) });
const MORNING = "08:00";
const switcher = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const weekday = () =>
  solvableRoster({
    name: "Weekday",
    staff: ["Emma", "Liam", "Olivia", "Noah"],
    assignments: { Kitchen: ["Emma"] },
  });

const twoRosters = () =>
  solvableRoster({
    name: "Weekday",
    staff: ["Emma", "Liam", "Olivia", "Noah"],
    assignments: { Kitchen: ["Emma"] },
    rosters: [{ name: "Weekend", posts: ["Terrace"], assignments: { Terrace: ["Liam"] } }],
  });

async function signIn(page: Page) {
  await waitForSignIn(page);
  await userMenu(page).click();
  await page.getByRole("button", { name: "Sign in with Google" }).click();
}

async function reassign(page: Page, from: string, to: string) {
  await shift(page, MORNING, from).click();
  await page.getByTestId("reassign-sheet").getByRole("button").filter({ hasText: to }).click();
  await expect(shift(page, MORNING, to)).toBeVisible();
}

/** The sync button's panel says this about the open roster; leaves the panel open. */
async function expectSync(page: Page, roster: string) {
  const line = page.getByText("This roster:");
  if (!(await line.isVisible())) await syncButton(page).click();
  await eventually(line).toHaveText(`This roster: ${roster}`);
}

const closeSync = async (page: Page) => {
  await syncButton(page).click();
  await expect(page.getByText("This roster:")).toBeHidden();
};

test.describe("sign-in", () => {
  test("signing in from the user menu shows the person and survives a reload; signing out ends it", async ({
    page,
    google,
    openApp,
    reloadApp,
  }) => {
    await openApp({ seed: weekday() });
    await signIn(page);
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();
    await reloadApp();
    await waitForSignIn(page);
    await userMenu(page).click();
    await expect(page.getByText(USER.email)).toBeVisible();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toHaveCount(0);
    await expect.poll(() => google.revoked).toHaveLength(1);
    await reloadApp();
    await userMenu(page).click();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(shift(page, MORNING, "Emma")).toBeVisible();
  });
});

test.describe("the cloud sync notice", () => {
  const TITLE = "Enable Cloud Sync";

  test("on a first visit it is a notice, not a dialog, and the app works around it; the X puts it away for good", async ({
    page,
    openApp,
    reloadApp,
  }) => {
    await openApp({ seed: weekday(), storage: { [DISMISSED]: null } });
    await expect(notice(page).getByRole("button", { name: "Connect Google Drive" })).toBeVisible();
    await expect(notice(page).getByText("Keep your schedules safe and synced with Google Drive")).toBeHidden();
    expect((await notice(page).boundingBox())!.height, "one short row").toBeLessThan(56);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await reassign(page, "Emma", "Olivia");
    await page.getByRole("navigation").getByRole("button", { name: "Staff" }).click();
    await page.getByRole("button", { name: "Add staff member" }).click();
    await expect(page.locator("[data-staff-row-id]")).toHaveCount(5);
    await expect(notice(page)).toBeVisible();
    await reloadApp();
    await notice(page).getByRole("button", { name: "Close" }).click();
    await expect(notice(page)).toHaveCount(0);
    await reloadApp();
    await waitForSignIn(page);
    await expect(notice(page)).toHaveCount(0);
  });

  test("closing the notice leaves a dot on the avatar and on its sign-in item until the person connects", async ({
    page,
    openApp,
    reloadApp,
  }) => {
    await openApp({ seed: weekday(), storage: { [DISMISSED]: null } });
    await expect(notice(page)).toBeVisible();
    await expect(pendingDot(page)).toHaveCount(0);
    await notice(page).getByRole("button", { name: "Close" }).click();
    await expect(pendingDot(page)).toBeVisible();
    await userMenu(page).click();
    await expect(pendingItemDot(page)).toBeVisible();
    await expect(pendingDot(page)).toBeVisible();
    await reloadApp();
    await expect(pendingDot(page)).toBeVisible();
    await waitForSignIn(page);
    await userMenu(page).click();
    await expect(pendingItemDot(page)).toBeVisible();
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();
    await expect(pendingDot(page)).toHaveCount(0);
  });

  test("Connect signs in and puts the data on Drive", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: { [DISMISSED]: null } });
    await waitForSignIn(page);
    await notice(page).getByRole("button", { name: "Connect Google Drive" }).click();
    await expect(notice(page)).toHaveCount(0);
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
  });

  test("asked for from the sync button it is a dialog: Not now closes it, Connect signs in", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await expect(notice(page)).toHaveCount(0);
    await syncButton(page).click();
    await page.getByRole("button", { name: "Connect Google Drive" }).click();
    await expect(dialog(page, TITLE)).toContainText("All data is stored in your private Google Drive");
    await expect(dialog(page, TITLE).getByRole("checkbox")).toHaveCount(0);
    await answer(page, TITLE, "Not now");
    await expect(dialog(page, TITLE)).toBeHidden();
    await syncButton(page).click();
    await page.getByRole("button", { name: "Connect Google Drive" }).click();
    await answer(page, TITLE, "Connect Google Drive");
    await expect(dialog(page, TITLE)).toBeHidden();
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
  });

  test("a session that expires after connecting from the dialog does not open the dialog again", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await syncButton(page).click();
    await page.getByRole("button", { name: "Connect Google Drive" }).click();
    await answer(page, TITLE, "Connect Google Drive");
    await expectSync(page, "synced");
    google.expireSession();
    await returnToTab(page);
    await expectSync(page, "not synced");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  for (const language of ["en", "he"] as const) {
    test(`in ${language} on a small phone the notice covers no bar and no floating button, also above an update notice`, async ({
      page,
      openApp,
    }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await openApp({ seed: weekday(), language, storage: { [DISMISSED]: null } });
      const clear = async (floating: Locator) => {
        await expect(notice(page)).toBeInViewport({ ratio: 1 });
        const box = (await notice(page).boundingBox())!;
        expect(box.y + box.height).toBeLessThan((await page.getByTestId("tab-assistant").boundingBox())!.y);
        const other = (await floating.boundingBox())!;
        const apart =
          box.y + box.height <= other.y || box.x + box.width <= other.x || other.x + other.width <= box.x;
        expect(apart, "the notice and the floating button are apart").toBe(true);
        for (const button of await notice(page).getByRole("button").all()) {
          await button.click({ trial: true });
          expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      };
      await clear(page.getByTestId("find-schedule-button"));

      await page.evaluate(async () => {
        const url = performance.getEntriesByType("resource").map((e) => e.name).find((name) => name.includes("/src/lib/appUpdate.ts"));
        const { markUpdateReady }: typeof import("../../../../src/lib/appUpdate") = await import(/* @vite-ignore */ url!);
        markUpdateReady();
      });
      const update = page.getByTestId("app-update-notice");
      await expect(update).toBeInViewport({ ratio: 1 });
      await clear(page.getByTestId("find-schedule-button"));
      const box = (await notice(page).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await update.boundingBox())!.y);

      await page.getByRole("navigation").getByRole("button").nth(2).click();
      await clear(page.getByRole("button", { name: language === "en" ? "Add staff member" : "הוספת איש צוות" }));
    });
  }

  test("a sheet from the bottom opens over the notice", async ({ page, openApp }) => {
    await openApp({ seed: weekday(), storage: { [DISMISSED]: null } });
    await expect(notice(page)).toBeVisible();
    await shift(page, MORNING, "Emma").click();
    await expect(page.getByTestId("reassign-sheet")).toBeVisible();
    const covered = await notice(page).evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return !el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
    expect(covered).toBe(true);
  });
});

test.describe("syncing", () => {
  test("the first sync covers the app until this device's data is on Drive", async ({ page, google, openApp }) => {
    const release = google.hold();
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expect(page.getByText("Syncing with Google Drive...")).toBeVisible();
    release();
    await expect(page.getByText("Syncing with Google Drive...")).toBeHidden();
    expect(google.staff()).toEqual(["Emma", "Liam", "Olivia", "Noah"]);
    expect(google.roster("roster-1").roster.assignments).toEqual([["staff-1", null], [null, null]]);
    await expectSync(page, "synced");
  });

  test("an edit reaches Drive", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    await closeSync(page);
    await reassign(page, "Emma", "Olivia");
    await eventually.poll(() => google.roster("roster-1").roster.assignments[0][0]).toBe("staff-3");
    await expectSync(page, "synced");
  });

  test("Sync now brings in another device's change", async ({ page, google, openApp, reloadApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.editRoster("roster-1", (file) => (file.roster.assignments[0][0] = "staff-4"));
    await page.getByRole("button", { name: "Sync now" }).click();
    await eventually(shift(page, MORNING, "Noah")).toBeVisible();
    await reloadApp();
    await expect(shift(page, MORNING, "Noah")).toBeVisible();
  });

  test("Sync now tries again after a failed sync", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.down = true;
    await page.getByRole("button", { name: "Sync now" }).click();
    await expectSync(page, "sync failed");
    google.down = false;
    await page.getByRole("button", { name: "Sync now" }).click();
    await expectSync(page, "synced");
  });
});

test.describe("when Google says no", () => {
  test("an expired session: Reconnect goes on syncing", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: { ...google.signedIn(), [DISMISSED]: null } });
    await expectSync(page, "synced");
    await closeSync(page);
    google.expireSession();
    await reassign(page, "Emma", "Olivia");
    await eventually(notice(page)).toContainText("Google Session Expired");
    await notice(page).getByRole("button", { name: "Reconnect" }).click();
    await eventually.poll(() => google.roster("roster-1").roster.assignments[0][0]).toBe("staff-3");
    await expect(notice(page)).toHaveCount(0);
  });

  test("no Drive permission: says so, and granting it syncs", async ({ page, google, openApp }) => {
    google.grantsDrive = false;
    await openApp({ seed: weekday(), storage: { ...google.signedIn(), [DISMISSED]: null } });
    await expect(notice(page)).toContainText("Drive Permission Not Granted");
    google.grantsDrive = true;
    await waitForSignIn(page);
    await notice(page).getByRole("button", { name: "Grant Drive Permission" }).click();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
    await expect(notice(page)).toHaveCount(0);
  });

  test("the X puts the notice of an expired session away for this visit only", async ({ page, google, openApp, reloadApp }) => {
    const storage = google.signedIn();
    google.expireSession();
    await openApp({ seed: weekday(), storage: { ...storage, [DISMISSED]: null } });
    await expect(notice(page)).toContainText("Google Session Expired");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await notice(page).getByRole("button", { name: "Close" }).click();
    await expect(notice(page)).toHaveCount(0);
    await reloadApp();
    await expect(notice(page)).toBeVisible();
  });
});

test.describe("conflicts", () => {
  test.describe("different data at the first sync", () => {
    const TITLE = "This device and Google Drive differ";

    test.beforeEach(async ({ page, google, openApp }) => {
      google.store(solvableRoster({ name: "Weekday", staff: ["Zoe", "Adam", "Mia"], assignments: { Kitchen: ["Zoe"] } }));
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expect(dialog(page, TITLE)).toBeVisible();
    });

    test("Use Drive data", async ({ page, reloadApp }) => {
      await answer(page, TITLE, "Use Drive data");
      await eventually(shift(page, MORNING, "Zoe")).toBeVisible();
      await reloadApp();
      await expect(shift(page, MORNING, "Zoe")).toBeVisible();
    });

    test("Keep local data", async ({ page, google }) => {
      await answer(page, TITLE, "Keep local data");
      await eventually.poll(() => google.staff()).toEqual(["Emma", "Liam", "Olivia", "Noah"]);
      await expect(shift(page, MORNING, "Emma")).toBeVisible();
    });
  });

  test.describe("the same roster changed on both sides", () => {
    const TITLE = 'The roster "Weekday" changed on another device';

    test.beforeEach(async ({ page, google, openApp }) => {
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expectSync(page, "synced");
      await closeSync(page);
      google.editRoster("roster-1", (file) => (file.roster.assignments[0][0] = "staff-4"));
      await reassign(page, "Emma", "Olivia");
      await eventually(dialog(page, TITLE)).toBeVisible();
    });

    test("Use Drive data", async ({ page }) => {
      await answer(page, TITLE, "Use Drive data");
      await eventually(shift(page, MORNING, "Noah")).toBeVisible();
    });

    test("Keep local data", async ({ page, google }) => {
      await answer(page, TITLE, "Keep local data");
      await eventually.poll(() => google.roster("roster-1").roster.assignments[0][0]).toBe("staff-3");
      await expect(shift(page, MORNING, "Olivia")).toBeVisible();
    });
  });

  test.describe("a roster only this device has", () => {
    const TITLE = "Some rosters exist only on this device";

    test.beforeEach(async ({ page, google, openApp, reloadApp }) => {
      await openApp({ seed: twoRosters(), storage: google.signedIn() });
      await expectSync(page, "synced");
      google.deleteRoster("roster-2");
      await page.evaluate((key) => localStorage.removeItem(key), RECORDS);
      await reloadApp();
      await eventually(dialog(page, TITLE)).toContainText("Weekend");
    });

    test("Add to Drive", async ({ page, google }) => {
      await answer(page, TITLE, "Add to Drive");
      await eventually.poll(() => google.rosterNames()).toEqual(["Weekday", "Weekend"]);
      await expect(switcher(page, "Weekday")).toBeVisible();
    });

    test("Remove from this device", async ({ page, google }) => {
      await answer(page, TITLE, "Remove from this device");
      await expect(dialog(page, TITLE)).toBeHidden();
      await switcher(page, "Weekday").click();
      const rows = page.getByRole("menu").getByRole("button", { name: /^Rename roster: / });
      await eventually(rows).toHaveCount(1);
      expect(google.rosterNames()).toEqual(["Weekday"]);
    });
  });

  test.describe("another Google account without data", () => {
    const TITLE = "This Google account has no roster data yet";

    test.beforeEach(async ({ page, google, openApp, reloadApp }) => {
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expectSync(page, "synced");
      await closeSync(page);
      await userMenu(page).click();
      await page.getByRole("button", { name: "Sign Out" }).click();
      google.user = SECOND_USER;
      await reloadApp();
      await signIn(page);
      await eventually(dialog(page, TITLE)).toBeVisible();
    });

    test("Upload my data", async ({ page, google }) => {
      await answer(page, TITLE, "Upload my data");
      await eventually.poll(() => google.rosterNames()).toEqual(["Weekday"]);
    });

    test("Not now writes no roster there", async ({ page, google }) => {
      await answer(page, TITLE, "Not now");
      await returnToTab(page);
      await expect(dialog(page, TITLE)).toBeHidden();
      expect(google.fileNames()).not.toContain("team.json");
      await expect(shift(page, MORNING, "Emma")).toBeVisible();
    });
  });
});

test.describe("live link", () => {
  const share = (page: Page) => dialog(page, "Share Schedule");
  const button = (page: Page, name: string) => share(page).getByRole("button", { name, exact: true });
  const link = (page: Page) => share(page).getByRole("textbox", { name: "Roster link" });

  async function openLiveLink(page: Page) {
    await page.getByRole("button", { name: "Share Schedule" }).click();
    await button(page, "Live link").click();
  }

  test("signing in goes on to creating a link anyone can open", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await openLiveLink(page);
    await button(page, "Sign in with Google").click();
    await button(page, "Create link").click();
    await expect(share(page)).toContainText("The link is up to date");
    const [sheet] = google.sheets();
    await expect(link(page)).toHaveValue(`https://docs.google.com/spreadsheets/d/${sheet.id}/edit?usp=sharing`);
    expect(sheet.isPublic).toBe(true);
    expect(sheet.text).toContain("Emma");
  });

  test("copy, publish an edit, then stop sharing after its confirm", async ({ page, google, context, openApp, reloadApp }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await openLiveLink(page);
    await button(page, "Create link").click();
    await button(page, "Copy").click();
    await expect(share(page)).toContainText("Link copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await link(page).inputValue());

    await reloadApp();
    await reassign(page, "Emma", "Olivia");
    await openLiveLink(page);
    await expect(share(page)).toContainText("There are unpublished changes");
    expect(google.sheets()[0].text).not.toContain("Olivia");
    await button(page, "Publish update").click();
    await expect(share(page)).toContainText("The link is up to date");
    expect(google.sheets()[0].text).toContain("Olivia");

    await button(page, "Stop sharing").click();
    await button(page, "Keep sharing").click();
    expect(google.sheets()).toHaveLength(1);
    await button(page, "Stop sharing").click();
    await expect(share(page)).toContainText("The link will stop working for everyone who has it");
    await button(page, "Stop sharing").click();
    await expect(button(page, "Create link")).toBeVisible();
    expect(google.sheets()).toEqual([]);
  });

  test("deleting a roster stops its live link first, and keeps the roster when that fails", async ({ page, google, openApp }) => {
    const title = 'Delete the roster "Weekday"?';
    const askToDelete = async () => {
      await switcher(page, "Weekday").click();
      await page.getByRole("button", { name: "Delete roster: Weekday" }).click();
    };
    await openApp({ seed: twoRosters(), storage: google.signedIn() });
    await openLiveLink(page);
    await button(page, "Create link").click();
    await expect(link(page)).toBeVisible();
    await page.keyboard.press("Escape");
    google.down = true;
    await askToDelete();
    await answer(page, title, "Delete roster");
    await expect(dialog(page, title).getByRole("alert")).toContainText("We couldn't stop the live link, so the roster was not deleted.");
    expect(google.sheets()[0].isPublic).toBe(true);
    await answer(page, title, "Cancel");

    google.down = false;
    await askToDelete();
    await expect(dialog(page, title)).toContainText("Deleting the roster also stops the link for everyone who has it.");
    await answer(page, title, "Delete roster");
    await expect(switcher(page, "Weekend")).toBeVisible();
    expect(google.sheets()).toEqual([]);
  });
});
