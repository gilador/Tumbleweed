import type { Page } from "@playwright/test";
import type { FormsDoc } from "../../../src/chat/model/contractTypes";
import type { SpeedReport } from "../../../src/speedCheck/report";
import { fakeModel, reportMemory } from "./assistant";
import { expect } from "./fixtures";

const PATH = "/app/speed-check.html";
const OWN_ENTRY = "the visitor's own";

const assign = (who: string, where: string, day: string, shift: string): FormsDoc =>
  ({
    forms: [{ form: "assign", who: [{ said: who }], where: [{ said: where }], when: [{ days: [day], shifts: [shift], from: null, until: null }], except: [] }],
  }) as unknown as FormsDoc;

const READS: Record<string, FormsDoc | null> = {
  "put emma on kitchen on monday morning": assign("emma", "kitchen", "monday", "morning"),
  "who is on the bar on sunday evening": null,
  "liam can't work on friday": null,
  "add yoni": null,
  "remove olivia from the team": null,
  "put noah on bar on tuesday morning": assign("noah", "bar", "tuesday", "morning"),
  "ava can't work on sunday": null,
  "put ben on floor on thursday night": null,
};

async function openSpeedCheck(page: Page) {
  await page.goto(PATH);
  await page.evaluate((own) => localStorage.setItem("speed-check-test", own), OWN_ENTRY);
}

async function readReport(page: Page): Promise<SpeedReport> {
  const result = page.getByTestId("speed-check-result");
  await expect(result).toBeVisible({ timeout: 90_000 });
  return JSON.parse((await result.inputValue()).split("\n").pop()!);
}

/** The visitor's storage as the browser has it: the check swapped the page's own view of it, so a plain page looks. */
async function expectVisitorStorageUntouched(page: Page) {
  const plain = await page.context().newPage();
  await plain.route("**/plain-page", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await plain.goto("/app/plain-page");
  expect(await plain.evaluate(() => ({ ...localStorage }))).toEqual({ "speed-check-test": OWN_ENTRY });
  expect(await plain.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  await plain.close();
}

export async function checkFullRun(page: Page) {
  // long enough for the page to show the download under way, which is how the check tells it from a stored file
  await fakeModel(page, { agreed: false, reads: READS, download: () => new Promise((resolve) => setTimeout(resolve, 300)) });
  await openSpeedCheck(page);
  await page.getByLabel("Which device is this").fill("Test device דגם 1");
  await page.getByRole("button", { name: /^Start/ }).click();
  const report = await readReport(page);

  expect(report.problems).toEqual([]);
  expect(report.device).toBe("Test device דגם 1");
  expect(report.loads.map((l) => l.from), "loaded, then loaded again after the reload").toEqual(["download", "download"]);
  expect(report.modelRunsOn).toBe("wasm");
  expect(report.idle!.frames).toBeGreaterThan(0);
  expect(report.solves).toHaveLength(3);
  expect(report.replies).toHaveLength(5);
  expect(report.replies[0].answer).toContain("Emma");
  expect(report.together).toHaveLength(3);
  for (const { overlapMs, frames } of report.together) {
    expect(overlapMs).toBeGreaterThan(0);
    expect(frames!.hidden).toBe(false);
  }
  await expectVisitorStorageUntouched(page);
}

export async function checkSchedulerOnly(page: Page) {
  await fakeModel(page, { agreed: false, download: () => Promise.reject(new Error("downloaded")) });
  await openSpeedCheck(page);
  await page.getByRole("button", { name: "Scheduler only, no download" }).click();
  const report = await readReport(page);
  expect(report.problems).toEqual([]);
  expect(report.solves).toHaveLength(3);
  expect(report.replies).toEqual([]);
  await expectVisitorStorageUntouched(page);
}

/** The app does not offer the assistant on a phone with little memory: Start then times the scheduler. */
export async function checkLittleMemory(page: Page) {
  await reportMemory(page, 4);
  await fakeModel(page, { agreed: false, download: () => Promise.reject(new Error("downloaded")) });
  await openSpeedCheck(page);
  await page.getByRole("button", { name: /^Start/ }).click();
  const report = await readReport(page);
  expect(report.problems).toEqual([]);
  expect(report.modelRunsOn).toBe("not offered on this device");
  expect(report.loads).toEqual([]);
  expect(report.solves).toHaveLength(3);
}

/** A phone that runs out of memory loads the page again by itself. */
export async function checkClosedByBrowser(page: Page) {
  await fakeModel(page, { agreed: false, download: () => new Promise(() => {}) });
  await openSpeedCheck(page);
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.locator("#speed-check")).toContainText("Loading the assistant");
  await page.reload();
  const report = await readReport(page);
  expect(report.problems).toHaveLength(1);
  expect(report.problems[0]).toContain("Loading the assistant");
}
