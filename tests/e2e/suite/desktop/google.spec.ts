import type { Page } from "@playwright/test";
import { DEMO, forbiddenRequests } from "../demo";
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
const people = (page: Page) => page.getByTestId("staff-member");
const tabs = (page: Page) => page.getByRole("tablist", { name: "Rosters" }).getByRole("tab");
const cell = (page: Page, post: number, shift: number) => page.locator(`.who[data-pi="${post}"][data-si="${shift}"]`);

const weekday = () =>
  solvableRoster({
    name: "Weekday",
    staff: ["Emma", "Liam", "Olivia", "Noah"],
    assignments: { Kitchen: ["Emma"] },
  });

const threeRosters = () =>
  solvableRoster({
    name: "Weekday",
    staff: ["Emma", "Liam", "Olivia", "Noah"],
    assignments: { Kitchen: ["Emma"] },
    rosters: [
      { name: "Weekend", posts: ["Terrace"], assignments: { Terrace: ["Liam"] } },
      { name: "Holiday", posts: ["Garden"], assignments: { Garden: ["Noah"] } },
    ],
  });

async function signIn(page: Page) {
  await waitForSignIn(page);
  await userMenu(page).click();
  await page.getByRole("button", { name: "Sign in with Google" }).click();
}

async function assign(page: Page, post: number, shift: number, name: string) {
  await cell(page, post, shift).click();
  await dialog(page, "Assign worker").getByRole("option", { name }).click();
  await expect(cell(page, post, shift)).toContainText(name);
}

async function deleteOpenRoster(page: Page) {
  await page.getByRole("button", { name: "Roster actions" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByTestId("roster-delete-confirm").click();
}

/** The sync button's tooltip says this about the open roster and the staff list. */
async function expectSync(page: Page, roster: string, staff = roster) {
  await page.getByTestId("staff-row").hover();
  await syncButton(page).hover();
  await syncButton(page).hover({ position: { x: 2, y: 2 } }); // a tooltip still closing ignores the first move
  await eventually(page.getByRole("tooltip")).toContainText(`This roster: ${roster}`);
  await eventually(page.getByRole("tooltip")).toContainText(`Staff list: ${staff}`);
  await page.getByTestId("staff-row").hover();
}

test.describe("sign-in", () => {
  test("the demo has no sign-in and never loads Google's script", async ({ page, openApp }) => {
    const forbidden = forbiddenRequests(page);
    await openApp({ path: DEMO });
    await expect(userMenu(page)).toHaveCount(0);
    expect(forbidden).toEqual([]);
  });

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
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();

    await waitForSignIn(page);
    await userMenu(page).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toHaveCount(0);
    await expect.poll(() => google.revoked).toHaveLength(1);
    await reloadApp();
    await userMenu(page).click();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(people(page)).toHaveCount(4);
  });

  test("closing Google's window leaves the person signed out and nothing on Drive", async ({ page, google, openApp }) => {
    google.signInEnds = "popup_closed";
    await openApp({ seed: weekday() });
    await signIn(page);
    await userMenu(page).click();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    expect(google.fileNames()).toEqual([]);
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
    await expect(notice(page)).toContainText("Keep your schedules safe and synced with Google Drive");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByTestId("staff-add").click();
    await expect(people(page)).toHaveCount(5);
    await page.getByRole("button", { name: "Privacy Policy" }).click();
    await dialog(page, "Privacy Policy").getByRole("button", { name: "Close" }).click();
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

  test("in Hebrew the dot sits on the avatar's end corner", async ({ page, openApp }) => {
    await openApp({ seed: weekday(), language: "he" });
    await expect(pendingDot(page)).toBeInViewport({ ratio: 1 });
    const dot = (await pendingDot(page).boundingBox())!;
    const avatar = (await pendingDot(page).locator("..").boundingBox())!;
    expect(dot.x, "the left corner, the end one in Hebrew").toBeCloseTo(avatar.x, 0);
    expect(dot.y).toBeCloseTo(avatar.y, 0);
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
    await expect(dialog(page, TITLE)).toContainText("All data is stored in your private Google Drive");
    await expect(dialog(page, TITLE).getByRole("checkbox")).toHaveCount(0);
    await answer(page, TITLE, "Not now");
    await expect(dialog(page, TITLE)).toBeHidden();
    await syncButton(page).click();
    await answer(page, TITLE, "Connect Google Drive");
    await expect(dialog(page, TITLE)).toBeHidden();
    await expect(userMenu(page).getByRole("img", { name: USER.name })).toBeVisible();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
  });

  test("a session that expires after connecting from the dialog does not open the dialog again", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await syncButton(page).click();
    await answer(page, TITLE, "Connect Google Drive");
    await expectSync(page, "synced");
    google.expireSession();
    await returnToTab(page);
    await expectSync(page, "not synced");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  for (const language of ["en", "he"] as const) {
    test(`in ${language} the notice leaves the footer and the find schedule button free`, async ({ page, openApp }) => {
      await openApp({ seed: weekday(), language, storage: { [DISMISSED]: null } });
      for (const size of [{ width: 1280, height: 800 }, { width: 1024, height: 768 }]) {
        await page.setViewportSize(size);
        await expect(notice(page)).toBeInViewport({ ratio: 1 });
        for (const button of await notice(page).getByRole("button").all()) await button.click({ trial: true });
        await page.getByTestId("find-schedule-button").click({ trial: true });
        for (const link of await page.locator("footer").getByRole("button").all()) await link.click({ trial: true });
      }
    });
  }

  test("on a phone held sideways the notice does not cover the find schedule button", async ({ page, openApp }) => {
    await openApp({ seed: weekday(), storage: { [DISMISSED]: null } });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('[data-compact="true"]')).toBeVisible();
    await expect(notice(page)).toBeInViewport({ ratio: 1 });
    const button = await page.getByTestId("find-schedule-button").boundingBox();
    const box = await notice(page).boundingBox();
    expect(box!.x + box!.width).toBeLessThan(button!.x);
  });
});

test.describe("syncing", () => {
  test("the first sync covers the app until this device's data is on Drive", async ({ page, google, openApp }) => {
    const release = google.hold();
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expect(page.getByText("Syncing with Google Drive...")).toBeVisible();
    release();
    await expect(page.getByText("Syncing with Google Drive...")).toBeHidden();
    expect(google.fileNames()).toEqual(["preferences.json", "roster-roster-1.json", "team.json"]);
    expect(google.staff()).toEqual(["Emma", "Liam", "Olivia", "Noah"]);
    expect(google.team().rosters).toEqual([{ id: "roster-1", name: "Weekday" }]);
    expect(google.roster("roster-1").roster.assignments).toEqual([["staff-1", null], [null, null]]);
    await expectSync(page, "synced");
  });

  test("a device with nothing of its own takes what is on Drive, without a question", async ({ page, google, openApp }) => {
    google.store(weekday());
    await openApp({ storage: google.signedIn() });
    await expect(tabs(page)).toHaveText(["Weekday"]);
    await expect(people(page)).toHaveCount(4);
    await expect(cell(page, 0, 0)).toContainText("Emma");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("an edit shows as syncing until it is on Drive", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    const release = google.hold();
    await assign(page, 1, 1, "Olivia");
    await expectSync(page, "syncing…");
    expect(google.roster("roster-1").roster.assignments[1][1]).toBeNull();
    release();
    await eventually.poll(() => google.roster("roster-1").roster.assignments[1][1]).toBe("staff-3");
    await expectSync(page, "synced");
  });

  test("coming back to the tab brings in another device's change", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.editTeam((team) => (team.userShiftData[1].user.name = "Lucas"));
    await returnToTab(page);
    await eventually(people(page).filter({ hasText: "Lucas" })).toBeVisible();
    await expect(people(page).filter({ hasText: "Liam" })).toHaveCount(0);
  });

  test("coming back to the tab brings in the theme and language chosen on another device", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.editPreferences({ theme: "dark", lang: "he" });
    await returnToTab(page);
    await eventually(page.locator("html")).toHaveClass(/dark/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    expect(google.writes.filter((name) => name === "preferences.json")).toHaveLength(1);
  });

  test("the sync button brings in another device's change", async ({ page, google, openApp, reloadApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.editRoster("roster-1", (file) => (file.roster.assignments[0][1] = "staff-4"));
    await syncButton(page).click();
    await eventually(cell(page, 0, 1)).toContainText("Noah");
    await reloadApp();
    await expect(cell(page, 0, 1)).toContainText("Noah");
  });

  test("a roster deleted here goes to Drive's trash, and one deleted elsewhere goes away here", async ({ page, google, openApp }) => {
    await openApp({ seed: threeRosters(), storage: google.signedIn() });
    await expectSync(page, "synced");
    await deleteOpenRoster(page);
    await eventually.poll(() => google.fileNames()).toEqual(["preferences.json", "roster-roster-2.json", "roster-roster-3.json", "team.json"]);
    await expectSync(page, "synced");
    google.deleteRoster("roster-3");
    await returnToTab(page);
    await eventually(tabs(page)).toHaveText(["Weekend"]);
  });

  test("Drive not answering: says the sync failed, keeps the edit, and sends it later", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.down = true;
    await assign(page, 1, 1, "Olivia");
    await expectSync(page, "sync failed");
    await expect(cell(page, 1, 1)).toContainText("Olivia");
    google.down = false;
    await returnToTab(page);
    await eventually.poll(() => google.roster("roster-1").roster.assignments[1][1]).toBe("staff-3");
    await expectSync(page, "synced");
  });

  test("the sync button tries again after a failed sync", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    google.down = true;
    await syncButton(page).click();
    await expectSync(page, "sync failed");
    google.down = false;
    await syncButton(page).click();
    await expectSync(page, "synced");
  });

  test("signing in with another account asks before uploading there", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    await userMenu(page).click();
    await page.getByRole("button", { name: "Sign Out" }).click();
    google.user = SECOND_USER;
    await signIn(page);
    await eventually(dialog(page, "This Google account has no roster data yet")).toBeVisible();
  });

  test("Not now for another account does not stop the first one from syncing again", async ({ page, google, openApp }) => {
    const signOut = async () => {
      await userMenu(page).click();
      await page.getByRole("button", { name: "Sign Out" }).click();
    };
    await openApp({ seed: weekday(), storage: google.signedIn() });
    await expectSync(page, "synced");
    await signOut();
    google.user = SECOND_USER;
    await signIn(page);
    await answer(page, "This Google account has no roster data yet", "Not now");
    await signOut();
    await assign(page, 1, 1, "Olivia");
    google.user = USER;
    await signIn(page);
    await eventually.poll(() => google.roster("roster-1").roster.assignments[1][1]).toBe("staff-3");
    await expectSync(page, "synced");
  });
});

test.describe("when Google says no", () => {
  test("an expired session: Reconnect goes on syncing", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday(), storage: { ...google.signedIn(), [DISMISSED]: null } });
    await expectSync(page, "synced");
    google.expireSession();
    await assign(page, 1, 1, "Olivia");
    await eventually(notice(page)).toContainText("Google Session Expired");
    await notice(page).getByRole("button", { name: "Reconnect" }).click();
    await expect(notice(page)).toHaveCount(0);
    await eventually.poll(() => google.roster("roster-1").roster.assignments[1][1]).toBe("staff-3");
    await expectSync(page, "synced");
  });

  test("a session that expired before the visit: Reconnect syncs", async ({ page, google, openApp }) => {
    const storage = google.signedIn();
    google.expireSession();
    await openApp({ seed: weekday(), storage: { ...storage, [DISMISSED]: null } });
    await waitForSignIn(page);
    await notice(page).getByRole("button", { name: "Reconnect" }).click();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
    await expectSync(page, "synced");
  });

  test("a session that expired since the last visit: Reconnect goes on syncing", async ({ page, google, openApp, reloadApp }) => {
    await openApp({ seed: weekday(), storage: { ...google.signedIn(), [DISMISSED]: null } });
    await expectSync(page, "synced");
    google.expireSession();
    await reloadApp();
    await waitForSignIn(page);
    await notice(page).getByRole("button", { name: "Reconnect" }).click();
    await expectSync(page, "synced");
    await expect(notice(page)).toHaveCount(0);
  });

  test("no Drive permission: says so, and granting it syncs", async ({ page, google, openApp }) => {
    google.grantsDrive = false;
    await openApp({ seed: weekday(), storage: { ...google.signedIn(), [DISMISSED]: null } });
    await expect(notice(page)).toContainText("Drive Permission Not Granted");
    expect(google.fileNames()).toEqual([]);
    google.grantsDrive = true;
    await waitForSignIn(page);
    await notice(page).getByRole("button", { name: "Grant Drive Permission" }).click();
    await eventually.poll(() => google.fileNames()).toContain("team.json");
    await expectSync(page, "synced");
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
  test.describe("this device and Drive hold different data at the first sync", () => {
    const TITLE = "This device and Google Drive differ";

    test.beforeEach(async ({ page, google, openApp }) => {
      google.store(
        solvableRoster({
          name: "Weekday",
          staff: ["Zoe", "Adam", "Mia"],
          assignments: { Kitchen: ["Zoe"] },
          rosters: [{ name: "Weekend", posts: ["Terrace"], assignments: { Terrace: ["Mia"] } }],
        })
      );
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expect(dialog(page, TITLE)).toContainText("Only on Drive (kept either way): Weekend");
      await expect(dialog(page, TITLE)).toContainText("the staff list (4 people here, 3 on Drive)");
    });

    test("Use Drive data replaces the staff and the roster here", async ({ page, google, reloadApp }) => {
      await answer(page, TITLE, "Use Drive data");
      await eventually(people(page)).toHaveCount(3);
      await expect(cell(page, 0, 0)).toContainText("Zoe");
      await expect(tabs(page)).toHaveText(["Weekday", "Weekend"]);
      await reloadApp();
      await expect(people(page)).toHaveCount(3);
      expect(google.staff()).toEqual(["Zoe", "Adam", "Mia"]);
    });

    test("Keep local data replaces them on Drive", async ({ page, google }) => {
      await answer(page, TITLE, "Keep local data");
      await eventually.poll(() => google.staff()).toEqual(["Emma", "Liam", "Olivia", "Noah"]);
      await eventually(tabs(page)).toHaveText(["Weekday", "Weekend"]);
      await expect(people(page)).toHaveCount(4);
      await expect(cell(page, 0, 0)).toContainText("Emma");
    });
  });

  test.describe("after both sides were in sync", () => {
    test.beforeEach(async ({ page, google, openApp }) => {
      await openApp({ seed: threeRosters(), storage: google.signedIn() });
      await expectSync(page, "synced");
    });

    test.describe("the staff list changed on both sides", () => {
      const TITLE = "The staff list changed on another device";

      test.beforeEach(async ({ page, google }) => {
        google.editTeam((team) => (team.userShiftData[1].user.name = "William"));
        await page.getByTestId("staff-add").click();
        await eventually(dialog(page, TITLE)).toBeVisible();
      });

      test("Use Drive data takes Drive's list", async ({ page, google }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(people(page)).toHaveCount(4);
        await expect(people(page).filter({ hasText: "William" })).toBeVisible();
        expect(google.staff()).toEqual(["Emma", "William", "Olivia", "Noah"]);
      });

      test("Keep local data writes this device's list", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.staff()).toEqual(expect.arrayContaining(["Liam", "Member 5"]));
        await expect(people(page)).toHaveCount(5);
      });
    });

    test.describe("the same roster changed on both sides", () => {
      const TITLE = 'The roster "Weekday" changed on another device';

      test.beforeEach(async ({ page, google }) => {
        google.editRoster("roster-1", (file) => (file.roster.assignments[0][0] = "staff-4"));
        await assign(page, 0, 0, "Olivia");
        await eventually(dialog(page, TITLE)).toContainText("Changes were made here and on another device");
      });

      test("Use Drive data takes Drive's roster", async ({ page, google }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(cell(page, 0, 0)).toContainText("Noah");
        expect(google.roster("roster-1").roster.assignments[0][0]).toBe("staff-4");
      });

      test("Keep local data writes this device's roster", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.roster("roster-1").roster.assignments[0][0]).toBe("staff-3");
        await expect(cell(page, 0, 0)).toContainText("Olivia");
      });
    });

    test.describe("a roster changed here was deleted on another device", () => {
      const TITLE = 'The roster "Weekday" changed on another device';

      test.beforeEach(async ({ page, google }) => {
        google.deleteRoster("roster-1");
        await assign(page, 0, 0, "Olivia");
        await eventually(dialog(page, TITLE)).toContainText("It was deleted on another device but changed here");
      });

      test("Use Drive data deletes it here too", async ({ page, google }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(tabs(page)).toHaveText(["Weekend", "Holiday"]);
        expect(google.fileNames()).not.toContain("roster-roster-1.json");
      });

      test("Keep local data puts it back on Drive", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.fileNames()).toContain("roster-roster-1.json");
        await eventually.poll(() => google.rosterNames().sort()).toEqual(["Holiday", "Weekday", "Weekend"]);
        await expect(tabs(page)).toHaveCount(3);
        await expect(cell(page, 0, 0)).toContainText("Olivia");
      });
    });

    test.describe("a roster deleted here changed on another device", () => {
      const TITLE = 'The roster "Weekday" changed on another device';

      test.beforeEach(async ({ page, google }) => {
        google.editRoster("roster-1", (file) => (file.roster.assignments[0][0] = "staff-4"));
        await deleteOpenRoster(page);
        await eventually(dialog(page, TITLE)).toContainText("It was deleted here but changed on another device");
      });

      test("Use Drive data brings it back", async ({ page }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(tabs(page)).toHaveCount(3);
        await tabs(page).last().click();
        await expect(cell(page, 0, 0)).toContainText("Noah");
      });

      test("Use Drive data brings it back with its name", async ({ page }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(tabs(page)).toHaveCount(3);
        await expect(tabs(page).filter({ hasText: "Weekday" })).toBeVisible();
      });

      test("Keep local data deletes it on Drive", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.fileNames()).not.toContain("roster-roster-1.json");
        await expect(tabs(page)).toHaveText(["Weekend", "Holiday"]);
      });
    });

    test.describe("several rosters were deleted here", () => {
      const TITLE = "Several rosters are missing on this device";

      test.beforeEach(async ({ page, google }) => {
        google.down = true;
        await deleteOpenRoster(page);
        await deleteOpenRoster(page);
        await expect(tabs(page)).toHaveText(["Holiday"]);
        await expectSync(page, "sync failed");
        google.down = false;
        await returnToTab(page);
        await eventually(dialog(page, TITLE)).toContainText("Weekday, Weekend were synced before");
      });

      test("Use Drive data brings them back", async ({ page }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(tabs(page)).toHaveCount(3);
        for (const name of ["Weekday", "Weekend", "Holiday"]) await expect(tabs(page).filter({ hasText: name })).toBeVisible();
      });

      test("Keep local data deletes them on Drive", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.fileNames()).toEqual(["preferences.json", "roster-roster-3.json", "team.json"]);
        await eventually.poll(() => google.rosterNames()).toEqual(["Holiday"]);
        await expect(tabs(page)).toHaveText(["Holiday"]);
      });
    });

    test.describe("several rosters were deleted on another device", () => {
      const TITLE = "Several rosters are missing on Google Drive";

      test.beforeEach(async ({ page, google }) => {
        google.deleteRoster("roster-2");
        google.deleteRoster("roster-3");
        await returnToTab(page);
        await eventually(dialog(page, TITLE)).toContainText("Weekend, Holiday are no longer on Google Drive");
      });

      test("Use Drive data deletes them here too", async ({ page }) => {
        await answer(page, TITLE, "Use Drive data");
        await eventually(tabs(page)).toHaveText(["Weekday"]);
      });

      test("Keep local data puts them back on Drive", async ({ page, google }) => {
        await answer(page, TITLE, "Keep local data");
        await eventually.poll(() => google.fileNames()).toEqual(expect.arrayContaining(["roster-roster-2.json", "roster-roster-3.json"]));
        await eventually.poll(() => google.rosterNames()).toHaveLength(3);
        await expect(tabs(page)).toHaveCount(3);
      });
    });

    test.describe("a roster only this device has, when it no longer knows what it synced", () => {
      const TITLE = "Some rosters exist only on this device";

      test.beforeEach(async ({ page, google, reloadApp }) => {
        google.deleteRoster("roster-3");
        await page.evaluate((key) => localStorage.removeItem(key), RECORDS);
        await reloadApp();
        await eventually(dialog(page, TITLE)).toContainText("Holiday are not on Google Drive");
      });

      test("Remove from this device", async ({ page, google }) => {
        await answer(page, TITLE, "Remove from this device");
        await eventually(tabs(page)).toHaveText(["Weekday", "Weekend"]);
        expect(google.fileNames()).not.toContain("roster-roster-3.json");
      });

      test("Add to Drive", async ({ page, google }) => {
        await answer(page, TITLE, "Add to Drive");
        await eventually.poll(() => google.fileNames()).toContain("roster-roster-3.json");
        await eventually.poll(() => google.rosterNames()).toEqual(["Weekday", "Weekend", "Holiday"]);
        await expect(tabs(page)).toHaveCount(3);
      });
    });

    test.describe("another Google account without data", () => {
      const TITLE = "This Google account has no roster data yet";

      test.beforeEach(async ({ page, google, reloadApp }) => {
        await userMenu(page).click();
        await page.getByRole("button", { name: "Sign Out" }).click();
        google.user = SECOND_USER;
        await reloadApp();
        await signIn(page);
        await eventually(dialog(page, TITLE)).toBeVisible();
      });

      test("Upload my data", async ({ page, google }) => {
        await answer(page, TITLE, "Upload my data");
        await eventually.poll(() => google.rosterNames()).toHaveLength(3);
        await expectSync(page, "synced");
      });

      test("Not now writes nothing there; the sync button asks again", async ({ page, google }) => {
        await answer(page, TITLE, "Not now");
        await assign(page, 1, 1, "Olivia");
        await returnToTab(page);
        await expect(dialog(page, TITLE)).toBeHidden();
        await syncButton(page).click();
        await eventually(dialog(page, TITLE)).toBeVisible();
        expect(google.fileNames()).not.toContain("team.json");
      });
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

  async function createLink(page: Page) {
    await openLiveLink(page);
    await button(page, "Create link").click();
    await expect(link(page)).toBeVisible();
  }

  test("signing in goes on to creating a link anyone can open, with the roster in it", async ({ page, google, openApp }) => {
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await openLiveLink(page);
    await expect(share(page)).toContainText("you need to sign in with Google");
    await button(page, "Sign in with Google").click();
    await expect(share(page)).toContainText("Anyone with the link can see the roster");
    expect(google.sheets()).toEqual([]);
    await button(page, "Create link").click();
    await expect(share(page)).toContainText("The link is up to date");
    const [sheet] = google.sheets();
    await expect(link(page)).toHaveValue(`https://docs.google.com/spreadsheets/d/${sheet.id}/edit?usp=sharing`);
    await expect(share(page).getByRole("link", { name: "Open" })).toHaveAttribute("href", await link(page).inputValue());
    expect(sheet.isPublic).toBe(true);
    expect(sheet.text).toContain("Kitchen");
    expect(sheet.text).toContain("Emma");
  });

  test("cancelling the sign-in goes back to the share options; a failed one says so", async ({ page, google, openApp }) => {
    google.signInEnds = "popup_closed";
    await openApp({ seed: weekday() });
    await waitForSignIn(page);
    await openLiveLink(page);
    await button(page, "Sign in with Google").click();
    await expect(button(page, "Sign in with Google")).toBeHidden();
    await expect(share(page).getByRole("alert")).toHaveCount(0);
    google.signInEnds = "server_error";
    await button(page, "Live link").click();
    await button(page, "Sign in with Google").click();
    await expect(share(page).getByRole("alert")).toHaveText("Sign-in didn't work. Try again.");
  });

  test.describe("signed in", () => {
    test.beforeEach(async ({ page, google, context, openApp }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expectSync(page, "synced");
    });

    test("Copy puts the link on the clipboard", async ({ page }) => {
      await createLink(page);
      await button(page, "Copy").click();
      await expect(share(page)).toContainText("Link copied");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await link(page).inputValue());
    });

    test("an edit is not on the link until Publish update; the link stays the same", async ({ page, google, reloadApp }) => {
      await createLink(page);
      const url = await link(page).inputValue();
      await page.keyboard.press("Escape");
      await assign(page, 1, 1, "Olivia");
      await reloadApp();
      await openLiveLink(page);
      await expect(share(page)).toContainText("There are unpublished changes");
      expect(google.sheets()[0].text).not.toContain("Olivia");
      await button(page, "Publish update").click();
      await expect(share(page)).toContainText("The link is up to date");
      expect(google.sheets()).toHaveLength(1);
      expect(google.sheets()[0].text).toContain("Olivia");
      await expect(link(page)).toHaveValue(url);
    });

    test("Stop sharing asks first; Keep sharing changes nothing", async ({ page, google }) => {
      await createLink(page);
      await button(page, "Stop sharing").click();
      await expect(share(page)).toContainText("The link will stop working for everyone who has it");
      await button(page, "Keep sharing").click();
      await expect(link(page)).toBeVisible();
      expect(google.sheets()[0].isPublic).toBe(true);
    });

    test("Stop sharing closes the link and moves the sheet to the trash", async ({ page, google }) => {
      await createLink(page);
      await button(page, "Stop sharing").click();
      await button(page, "Stop sharing").click();
      await expect(button(page, "Create link")).toBeVisible();
      expect(google.sheets()).toEqual([]);
    });

    test("Google not answering: says so and leaves no link behind", async ({ page, google }) => {
      await openLiveLink(page);
      google.down = true;
      await button(page, "Create link").click();
      await expect(share(page).getByRole("alert")).toHaveText("We couldn't update the link. Check your connection and try again.");
      await expect(button(page, "Create link")).toBeEnabled();
    });

    test("WhatsApp can send the live link", async ({ page, google }) => {
      await page.getByRole("button", { name: "Share Schedule" }).click();
      await button(page, "WhatsApp").click();
      await share(page).getByRole("button", { name: /^Link to the roster/ }).click();
      await button(page, "Create link").click();
      const send = share(page).getByRole("link");
      await expect(send).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
      expect(decodeURIComponent((await send.getAttribute("href")) ?? "")).toContain(google.sheets()[0].id);
    });
  });

  test("deleting a roster stops its live link first, and keeps the roster when that fails", async ({ page, google, openApp }) => {
    const title = 'Delete the roster "Weekday"?';
    await openApp({ seed: threeRosters(), storage: google.signedIn() });
    await expectSync(page, "synced");
    await createLink(page);
    await page.keyboard.press("Escape");
    google.down = true;
    await deleteOpenRoster(page);
    await expect(dialog(page, title).getByRole("alert")).toContainText("We couldn't stop the live link, so the roster was not deleted.");
    await expect(dialog(page, title).getByRole("button", { name: "Delete anyway" })).toBeEnabled();
    expect(google.sheets()[0].isPublic).toBe(true);
    await answer(page, title, "Cancel");
    await expect(tabs(page)).toHaveText(["Weekday", "Weekend", "Holiday"]);

    google.down = false;
    await page.getByRole("button", { name: "Roster actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await expect(dialog(page, title)).toContainText("Deleting the roster also stops the link for everyone who has it.");
    await answer(page, title, "Delete roster");
    await expect(tabs(page)).toHaveText(["Weekend", "Holiday"]);
    expect(google.sheets()).toEqual([]);
  });

  test.describe("made with another Google account", () => {
    const WRONG_ACCOUNT =
      "This link was created with a different Google account (dana@example.test). Sign in with that account to update or stop it.";
    const signOut = async (page: Page) => {
      await userMenu(page).click();
      await page.getByRole("button", { name: "Sign Out" }).click();
    };
    const stopSharing = async (page: Page) => {
      await button(page, "Stop sharing").click();
      await button(page, "Stop sharing").click();
    };
    const storedLinks = (page: Page) => page.evaluate(() => localStorage.getItem("tumbleweed-live-links"));

    test.beforeEach(async ({ page, google, openApp }) => {
      await openApp({ seed: weekday(), storage: google.signedIn() });
      await expectSync(page, "synced");
      await createLink(page);
    });

    test("Stop sharing after signing in as someone else says whose link it is and keeps it", async ({ page, google }) => {
      const stored = await storedLinks(page);
      await page.keyboard.press("Escape");
      await signOut(page);
      google.user = SECOND_USER;
      await signIn(page);
      await answer(page, "This Google account has no roster data yet", "Not now");
      await openLiveLink(page);
      await stopSharing(page);
      await expect(share(page).getByRole("alert")).toHaveText(WRONG_ACCOUNT);
      expect(await storedLinks(page)).toBe(stored);
      google.user = USER;
      expect(google.sheets()).toMatchObject([{ isPublic: true }]);
    });

    test("an expired session continued as someone else does not touch the sheet or forget the link", async ({ page, google }) => {
      const stored = await storedLinks(page);
      const [{ id }] = google.sheets();
      google.expireSession();
      await stopSharing(page);
      await expect(button(page, "Sign in again")).toBeVisible();
      const sheetRequests: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes(id)) sheetRequests.push(`${request.method()} ${request.url()}`);
      });
      google.user = SECOND_USER;
      await button(page, "Sign in again").click();
      await answer(page, "This Google account has no roster data yet", "Not now");
      await expect(share(page).getByRole("alert")).toHaveText(WRONG_ACCOUNT);
      expect(await storedLinks(page)).toBe(stored);
      expect(sheetRequests).toEqual([]);
      google.user = USER;
      expect(google.sheets()).toMatchObject([{ id, isPublic: true }]);
    });

    test("WhatsApp updates the link right after its owner signs in again", async ({ page, google }) => {
      await page.keyboard.press("Escape");
      await signOut(page);
      await assign(page, 1, 1, "Olivia");
      await page.getByRole("button", { name: "Share Schedule" }).click();
      await button(page, "WhatsApp").click();
      await share(page).getByRole("button", { name: /^Link to the roster/ }).click();
      await button(page, "Sign in with Google").click();
      await expect(share(page).getByRole("link")).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
      await expect(share(page).getByRole("alert")).toHaveCount(0);
      expect(google.sheets()).toHaveLength(1);
      expect(google.sheets()[0].text).toContain("Olivia");
    });
  });
});
