import type { Browser, Page } from "@playwright/test";
import { ANSWER, answered, collect, expect, expectOnlyAllowed, ID, kept, names, type Sent, settle, test, USER, UUID } from "../analytics";
import { DEMO, storedData } from "../demo";
import { eventually, returnToTab } from "../google";
import { LOCAL_STORAGE_KEY } from "../../../../src/lib/localStorageUtils";
import { seedRoster, solvableRoster } from "../seeds";

const STAFF = ["Emma", "Liam", "Olivia", "נועה לוי"];
const POSTS = ["Kitchen", "Bar"];
const NAMES = /Emma|Liam|Olivia|נועה|Kitchen|Terrace|Post 3|Member 5/;

const TITLE = "Help make Tumbleweed better";
const prompt = (page: Page) => page.getByTestId("analytics-prompt");
const layer = (page: Page, name: "Visits" | "Usage") => page.getByRole("switch", { name });
const save = (page: Page) => prompt(page).getByRole("button", { name: "Save choice" }).click();
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const storedId = (page: Page) => page.evaluate((key) => localStorage.getItem(key), ID);

async function openSettings(page: Page) {
  await page.getByRole("button", { name: "User menu" }).click();
  await page.getByTestId("assistant-column-header").getByRole("button", { name: "Settings" }).click();
  await expect(settings(page)).toBeVisible();
}

const addPost = (page: Page) => page.getByTestId("add-position-button").click();

test("before the answer nothing is sent or stored, and the question is a dialog over the app", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster() });
  await expect(page.getByRole("dialog", { name: TITLE })).toBeVisible();
  await expect(prompt(page)).toBeInViewport({ ratio: 1 });
  await expect(layer(page, "Visits")).toBeChecked();
  await expect(layer(page, "Usage")).toBeChecked();
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });
});

for (const { how, dismiss } of [
  { how: "Escape", dismiss: (page: Page) => page.keyboard.press("Escape") },
  { how: "the close button", dismiss: (page: Page) => prompt(page).getByRole("button", { name: "Close" }).click() },
  { how: "a click outside", dismiss: (page: Page) => page.mouse.click(10, 10) },
]) {
  test(`closing the question with ${how} stores and sends nothing, and it is back after a reload`, async ({
    page,
    openApp,
    reloadApp,
    sent,
  }) => {
    await openApp({ seed: solvableRoster() });
    await layer(page, "Usage").click();
    await dismiss(page);
    await expect(prompt(page)).toHaveCount(0);
    await addPost(page);
    await settle(page);
    expect(names(sent)).toEqual([]);
    expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });

    await reloadApp();
    await expect(layer(page, "Usage")).toBeChecked();
    await settle(page);
    expect(names(sent)).toEqual([]);
  });
}

test("the privacy policy opens over the question, and reading it stores and sends nothing", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster() });
  await prompt(page).getByRole("link", { name: "Privacy Policy" }).click();
  const policy = page.getByRole("dialog", { name: "Privacy Policy" });
  await expect(policy).toContainText("Information We Collect");
  await policy.getByRole("button", { name: "Close" }).click();
  await expect(policy).toBeHidden();
  await expect(prompt(page)).toBeVisible();
  await prompt(page).getByRole("link", { name: "Privacy Policy" }).click();
  await expect(policy).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(policy).toBeHidden();
  await expect(prompt(page)).toBeVisible();
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });
});

test("saved data from a newer version: its screen is not blocked by the question", async ({ page, openApp }) => {
  await openApp({ storage: { [LOCAL_STORAGE_KEY]: JSON.stringify({ ...solvableRoster(), schemaVersion: 99 }) }, waitForShell: false });
  await page.getByRole("alertdialog").getByRole("button").click({ trial: true });
  await expect(prompt(page)).toHaveCount(0);
});

test("on a first visit the question is the only dialog; the cloud sync notice waits under it", async ({ page, openApp }) => {
  await openApp({ seed: solvableRoster(), storage: { "tumbleweed-drive-connect-dismissed": null } });
  const notice = page.getByTestId("drive-notice");
  const driveDialog = page.getByRole("dialog", { name: "Enable Cloud Sync", includeHidden: true });
  await expect(prompt(page)).toBeVisible();
  await expect(notice).toBeAttached();
  await expect(driveDialog).toHaveCount(0);
  await save(page);
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await addPost(page);
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});

test("a session with both on sends only listed events and properties, and no name that is on screen", async ({
  page,
  openApp,
  reloadApp,
  sent,
}) => {
  await openApp({ seed: seedRoster({ staff: STAFF, posts: POSTS, shifts: 2 }) });
  await save(page);
  await expect(prompt(page)).toBeHidden();
  await expect.poll(() => names(sent)).toEqual(["$pageview"]);

  await addPost(page);
  await page.locator("input[data-pos-id]").fill("Terrace");
  await page.locator("input[data-pos-id]").press("Enter");
  await page.getByTestId("staff-add").click();
  await page.getByTestId("staff-member").first().click();
  await page.getByTestId("find-schedule-button").click();
  await expect.poll(() => names(sent), { timeout: 30_000 }).toContain("optimizer-run-multi");
  expect(names(sent)).toEqual(expect.arrayContaining(["post-add", "post-rename"]));

  const id = await storedId(page);
  expect(id).toMatch(UUID);
  expect(await kept(page)).toEqual({ local: [ANSWER, ID], session: [], cookie: "" });

  await reloadApp();
  await expect(prompt(page)).toHaveCount(0);
  await expect.poll(() => names(sent).filter((n) => n === "$pageview")).toHaveLength(2);

  expectOnlyAllowed(sent, "app", "local");
  expect([...new Set(sent.map((s) => s.distinctId))]).toEqual([id]);
  for (const { body } of sent) expect(body).not.toMatch(NAMES);
  expect(sent.find((s) => s.event === "post-rename")!.properties).not.toHaveProperty("from");
});

test("leaving the app sends the page leave", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster(), storage: answered(true, false) });
  await expect.poll(() => names(sent)).toEqual(["$pageview"]);
  await page.goto("about:blank");
  await expect.poll(() => names(sent)).toEqual(["$pageview", "$pageleave"]);
  expectOnlyAllowed(sent, "app", "local");
});

test("with usage off only visits are sent", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster() });
  await layer(page, "Usage").click();
  await save(page);
  await addPost(page);
  await settle(page);
  expect(names(sent)).toEqual(["$pageview"]);
});

test("turning visits off in the question turns usage off, keeps no id and sends nothing", async ({ page, openApp, reloadApp, sent }) => {
  await openApp({ seed: solvableRoster() });
  await layer(page, "Visits").click();
  await expect(layer(page, "Usage")).not.toBeChecked();
  await expect(layer(page, "Usage")).toBeDisabled();
  await save(page);
  await addPost(page);
  await reloadApp();
  await expect(prompt(page)).toHaveCount(0);
  await settle(page);
  expect(names(sent)).toEqual([]);
  expect((await kept(page)).local).toEqual([ANSWER]);
});

test("the settings change the answer at once: visits off stops everything and removes the id", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster(), storage: answered(true, true) });
  await expect.poll(() => names(sent)).toEqual(["$pageview"]);
  await openSettings(page);
  await expect(settings(page)).toContainText("Privacy");
  await layer(page, "Visits").click();
  await expect(layer(page, "Usage")).toBeDisabled();
  expect(await storedId(page)).toBeNull();
  await page.keyboard.press("Escape");
  await addPost(page);
  await settle(page);
  expect(names(sent)).toEqual(["$pageview"]);
});

test("an answer to an older version of the question is asked again, starting from that answer", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster(), storage: { [ANSWER]: JSON.stringify({ version: 0, visits: true, usage: false }) } });
  await expect(layer(page, "Visits")).toBeChecked();
  await expect(layer(page, "Usage")).not.toBeChecked();
  await settle(page);
  expect(names(sent)).toEqual([]);
});

test("the address goes out without its hash and flags, only the campaign tags stay", async ({ page, openApp, sent }) => {
  await openApp({ seed: solvableRoster(), storage: answered(true, true) });
  await expect.poll(() => names(sent)).toHaveLength(1);
  sent.length = 0;
  await page.goto("/app/?diag=1&fbclid=abc&utm_source=newsletter#privacy_policy");
  await expect.poll(() => names(sent)).toContain("$pageview");
  const { properties, body } = sent.find((s) => s.event === "$pageview")!;
  expect(properties.$current_url).toMatch(/\/app\/\?utm_source=newsletter$/);
  expect(properties.utm_source).toBe("newsletter");
  expect(body).not.toMatch(/fbclid|diag|privacy_policy/);
});

test.describe("the demo", () => {
  const OWN = "11111111-1111-4111-8111-111111111111";

  for (const [how, answer] of [
    ["without an answer", {}],
    ["with usage off", answered(true, false, OWN)],
  ] as const) {
    test(`${how} it asks nothing, invites to nothing and sends nothing`, async ({ page, openApp, sent }) => {
      await openApp({ path: DEMO, storage: { "tumbleweed-drive-connect-dismissed": null, ...answer } });
      await page.getByTestId("staff-add").click();
      await settle(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      for (const id of ["analytics-prompt", "drive-notice", "drive-pending-dot", "app-update-notice"]) await expect(page.getByTestId(id)).toHaveCount(0);
      expect(names(sent)).toEqual([]);
      const { local } = await storedData(page);
      expect(Object.keys(local).filter((key) => key.startsWith("tumbleweed-analytics")).sort()).toEqual(Object.keys(answer).sort());
    });
  }

  test("with usage on it sends its own events only, under the visitor's id, and keeps nothing of it", async ({ page, openApp, sent }) => {
    await openApp({ path: DEMO, storage: answered(true, true, OWN) });
    await expect.poll(() => names(sent)).toEqual(["demo-opened"]);
    expect(sent[0].properties).toMatchObject({ surface: "demo", placement: "full", language: "en" });
    await page.getByTestId("staff-add").click();
    await expect.poll(() => names(sent)).toEqual(["demo-opened", "demo-action"]);
    expect(await kept(page)).toEqual({ local: [], session: [], cookie: "" });
    await page.goto("about:blank");
    await settle(page);
    expect(names(sent)).toEqual(["demo-opened", "demo-action"]);
    expectOnlyAllowed(sent, "demo", "local");
    expect(new Set(sent.map((s) => s.distinctId))).toEqual(new Set([OWN]));
  });
});

test.describe("Do Not Track", () => {
  test.use({ doNotTrack: true });

  test("the demo sends nothing, whatever was answered before", async ({ page, openApp, sent }) => {
    await openApp({ path: DEMO, storage: answered(true, true) });
    await page.getByTestId("staff-add").click();
    await settle(page);
    expect(names(sent)).toEqual([]);
  });

  test("no question, nothing sent, nothing stored", async ({ page, openApp, sent }) => {
    await openApp({ seed: solvableRoster() });
    await addPost(page);
    await settle(page);
    await expect(prompt(page)).toHaveCount(0);
    expect(names(sent)).toEqual([]);
    expect((await kept(page)).local).toEqual([]);
    await page.keyboard.press("Escape");
    await openSettings(page);
    await expect(settings(page)).toContainText("Nothing is counted in this browser");
  });
});

test.describe("with Google Drive", () => {
  const OWN = "11111111-1111-4111-8111-111111111111";
  const OTHER = "22222222-2222-4222-8222-222222222222";

  /** Another device of the same person, with its own browser storage. */
  async function secondDevice(browser: Browser, url: string, storage: Record<string, string | null>) {
    const context = await browser.newContext();
    const sent: Sent[] = [];
    await collect(context, sent);
    await context.addInitScript((entries) => {
      if (localStorage.getItem("device-ready")) return;
      localStorage.setItem("device-ready", "1");
      for (const [key, value] of Object.entries(entries)) if (value !== null) localStorage.setItem(key, value);
    }, { "tumbleweed-lang": "en", "tumbleweed-drive-connect-dismissed": "true", ...storage });
    return { context, page: await context.newPage(), sent, url };
  }

  test("two devices end with the same id, and nothing about the account is sent", async ({ page, browser, baseURL, google, openApp, sent }) => {
    await openApp({ seed: solvableRoster(), storage: { ...google.signedIn(), ...answered(true, true, OWN) } });
    await eventually.poll(() => google.fileNames()).toContain("preferences.json");
    await eventually.poll(() => google.preferences().analyticsId).toBe(OWN);

    const second = await secondDevice(browser, baseURL!, { ...google.signedIn(), ...answered(true, true, OTHER) });
    await google.install(second.context);
    await second.page.goto(second.url);
    await eventually.poll(() => storedId(second.page)).toBe(OWN);
    await eventually(second.page.getByText("Syncing with Google Drive...")).toBeHidden();
    second.sent.length = 0;
    await second.page.reload();
    await eventually.poll(() => names(second.sent)).toContain("$pageview");
    const after = second.sent.filter((s) => s.event === "$pageview");
    expect(after.map((s) => s.distinctId)).toEqual([OWN]);
    expect(google.preferences().analyticsId).toBe(OWN);

    expectOnlyAllowed([...sent, ...second.sent], "app", "local");
    for (const { body, event } of [...sent, ...second.sent]) {
      expect(event).not.toMatch(/identify|alias|merge/);
      for (const secret of [USER.email, USER.name, "file-", "token-"]) expect(body).not.toContain(secret);
    }
    await second.context.close();
  });

  test("the id is written once; coming back to the tab and reloading write nothing", async ({ page, google, openApp, reloadApp }) => {
    await openApp({ seed: solvableRoster(), storage: { ...google.signedIn(), ...answered(true, true) } });
    await eventually.poll(() => google.writes.filter((name) => name === "preferences.json")).toHaveLength(1);
    await eventually(page.getByText("Syncing with Google Drive...")).toBeHidden();
    await returnToTab(page);
    await settle(page);
    await reloadApp();
    await eventually(page.getByText("Syncing with Google Drive...")).toBeHidden();
    await settle(page);
    expect(google.writes.filter((name) => name === "preferences.json")).toHaveLength(1);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test.describe("requests to Google (.claude/rules/performance.md)", () => {
    const downloads = (requests: string[]) => requests.filter((request) => request.includes("alt=media"));

    test.beforeEach(async ({ page, google, openApp }) => {
      await openApp({ seed: solvableRoster(), storage: { ...google.signedIn(), ...answered(true, true) } });
      await eventually.poll(() => google.fileNames()).toContain("preferences.json");
      await eventually(page.getByText("Syncing with Google Drive...")).toBeHidden();
      await settle(page);
      google.requests = [];
    });

    test("none while idle, and at most two, with no download, on coming back to the tab or reloading", async ({ page, google, reloadApp }) => {
      await page.waitForTimeout(4000);
      expect(google.requests).toEqual([]);

      await returnToTab(page);
      await expect.poll(() => google.requests).not.toEqual([]);
      await settle(page);
      expect(google.requests.length, google.requests.join("\n")).toBeLessThanOrEqual(2);
      expect(downloads(google.requests)).toEqual([]);

      google.requests = [];
      await reloadApp();
      await expect.poll(() => google.requests).not.toEqual([]);
      await settle(page);
      expect(google.requests.length, google.requests.join("\n")).toBeLessThanOrEqual(2);
      expect(downloads(google.requests)).toEqual([]);
    });

    test("five returns in a row are one check, and a later one waits; the sync button does not", async ({ page, google }) => {
      for (let i = 0; i < 5; i++) {
        await returnToTab(page);
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
        await page.waitForTimeout(300);
      }
      await expect.poll(() => google.requests).not.toEqual([]);
      await page.waitForTimeout(3000);
      await returnToTab(page);
      await settle(page);
      expect(google.requests.length, google.requests.join("\n")).toBeLessThanOrEqual(2);

      google.requests = [];
      await page.getByRole("button", { name: "Sync status" }).click();
      await expect.poll(() => google.requests).toHaveLength(2);
    });
  });

  test("turning visits off removes the id from Drive, and later syncs leave it out", async ({ page, google, openApp }) => {
    await openApp({ seed: solvableRoster(), storage: { ...google.signedIn(), ...answered(true, true, OWN) } });
    await eventually.poll(() => google.fileNames()).toContain("preferences.json");
    await eventually(page.getByText("Syncing with Google Drive...")).toBeHidden();
    await openSettings(page);
    await layer(page, "Visits").click();
    await eventually.poll(() => google.preferences()).toEqual({ theme: expect.any(String), lang: "en" });
    expect(await storedId(page)).toBeNull();
    await returnToTab(page);
    await settle(page);
    expect(google.preferences()).not.toHaveProperty("analyticsId");
  });

  test("a device that was not asked yet leaves the id on Drive alone, and takes it once it agrees", async ({ page, browser, baseURL, google, openApp }) => {
    await openApp({ seed: solvableRoster(), storage: { ...google.signedIn(), ...answered(true, true, OWN) } });
    await eventually.poll(() => google.fileNames()).toContain("preferences.json");

    const second = await secondDevice(browser, baseURL!, google.signedIn());
    await google.install(second.context);
    await second.page.goto(second.url);
    await expect(prompt(second.page)).toBeVisible();
    await eventually(second.page.getByText("Syncing with Google Drive...")).toBeHidden();
    await second.page.keyboard.press("Escape");
    await second.page.getByRole("button", { name: "User menu" }).click();
    await second.page.getByRole("button", { name: "Dark", exact: true }).click();
    await eventually.poll(() => google.preferences().theme).toBe("dark");
    expect(google.preferences().analyticsId).toBe(OWN);
    expect(await storedId(second.page)).toBeNull();
    await second.page.reload();
    await save(second.page);
    await eventually.poll(() => storedId(second.page)).toBe(OWN);
    await second.context.close();
  });
});
