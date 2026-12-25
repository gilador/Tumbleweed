import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { LOCAL_STORAGE_KEY } from "../../../src/lib/localStorageUtils";
import type { PersistedShiftData } from "../../../src/stores/shiftStore";

export { expect };

export interface OpenAppOptions {
  /** The saved roster and people the app starts with (see seeds.ts). Without it: the first-run sample data. */
  seed?: PersistedShiftData;
  /** Default "en". */
  language?: "en" | "he";
  /** More localStorage entries; null leaves a default entry (language, Drive notice) unset. */
  storage?: Record<string, string | null>;
  /** The address to open, with its query. Default "/" (the app). */
  path?: string;
  /** false: do not wait for the layout (a test of a screen shown instead of it). */
  waitForShell?: boolean;
}

interface SuiteFixtures {
  /** Seeds this test's browser storage, opens the app and waits until its data is loaded. Once per test. */
  openApp: (options?: OpenAppOptions) => Promise<void>;
  /** Waits until every edit made so far is stored. Assert the edit's visible result first. */
  waitForSaved: () => Promise<void>;
  /** waitForSaved, then a real reload: the app starts from what it saved itself. */
  reloadApp: () => Promise<void>;
}

interface SuiteOptions {
  /** true: uncaught page errors do not fail the test. */
  allowPageErrors: boolean;
}

const SEEDED_KEY = "suite-seeded";

const desktopShell = (page: Page) => page.locator('[data-layout="c"]');
const SHELLS: Record<string, (page: Page) => Locator> = {
  "suite-desktop": desktopShell,
  "suite-phone": (page) => page.getByRole("navigation"),
  "suite-desktop-google": desktopShell,
  // a dialog about what is on Drive can open with the app and hides the rest from role queries
  "suite-phone-google": (page) => page.getByRole("navigation", { includeHidden: true }),
  "suite-desktop-dev-site": desktopShell,
  // here and on the analytics server the consent dialog opens with the app, with the same effect
  "suite-phone-dev-site": (page) => page.getByRole("navigation", { includeHidden: true }),
  "suite-desktop-safari-share": desktopShell,
  "suite-phone-safari-share": (page) => page.getByRole("navigation"),
  "suite-desktop-safari-demo": desktopShell,
  "suite-phone-safari-demo": (page) => page.getByRole("navigation"),
  "suite-desktop-analytics": desktopShell,
  "suite-phone-analytics": (page) => page.getByRole("navigation", { includeHidden: true }),
  "suite-short": (page) => page.locator('[data-layout="a"][data-compact="true"]'),
};

/**
 * The address the page loaded one of the app's own modules from. The dev server may add a query to it,
 * and importing any other address would give a second copy with its own state.
 */
async function moduleUrl(page: Page, path: string): Promise<string> {
  const urls = await page.evaluate(
    (path) => performance.getEntriesByType("resource").map((e) => e.name).filter((name) => new URL(name).pathname.endsWith(path)),
    path
  );
  const unique = [...new Set(urls)];
  if (unique.length !== 1) throw new Error(`Expected one loaded copy of ${path}, found ${unique.length}`);
  return unique[0];
}

/**
 * Fixes "now" for the whole test; call it before openApp. Plain page.clock also replaces `performance`
 * with one that lists no resources, which moduleUrl needs, so the browser's own list is put back.
 */
export async function setFixedTime(page: Page, time: string) {
  type WithNative = typeof globalThis & { suiteNativePerformance?: Performance };
  const context = page.context();
  await context.addInitScript(() => {
    (globalThis as WithNative).suiteNativePerformance ??= performance;
  });
  await page.clock.setFixedTime(time);
  await context.addInitScript(() => {
    const native = (globalThis as WithNative).suiteNativePerformance;
    if (native) performance.getEntriesByType = (type) => native.getEntriesByType(type);
  });
}

async function waitUntilLoaded(page: Page) {
  const url = await moduleUrl(page, "/src/lib/localLoadState.ts");
  await page.evaluate(async (url) => {
    const { getLocalLoadState, subscribeLocalLoadState }: typeof import("../../../src/lib/localLoadState") =
      await import(/* @vite-ignore */ url);
    await new Promise<void>((resolve) => {
      const check = () => {
        if (getLocalLoadState() !== "pending") resolve();
      };
      subscribeLocalLoadState(check);
      check();
    });
  }, url);
}

async function waitUntilSaved(page: Page) {
  const urls = {
    store: await moduleUrl(page, "/src/stores/shiftStore.ts"),
    storage: await moduleUrl(page, "/src/lib/localStorageUtils.ts"),
  };
  await page.evaluate(async (urls) => {
    const store: typeof import("../../../src/stores/shiftStore") = await import(/* @vite-ignore */ urls.store);
    const storage: typeof import("../../../src/lib/localStorageUtils") = await import(/* @vite-ignore */ urls.storage);
    // a running find-schedule holds saving; its save is queued when it releases
    await store.whenPersistenceIdle();
    await storage.whenRosterSavesSettled();
  }, urls);
}

export const test = base.extend<SuiteFixtures & SuiteOptions>({
  allowPageErrors: [false, { option: true }],

  context: async ({ context, allowPageErrors }, use) => {
    const pageErrors: string[] = [];
    context.on("weberror", (e) => pageErrors.push(e.error().stack ?? e.error().message));
    // the assistant's model (about 1 GB)
    await context.route("**/huggingface.co/**", (route) => route.abort());
    // a server's fake key must not reach the real service; the analytics tests answer for it themselves
    await context.route(/^https:\/\/[^/]*posthog\.com\//, (route) => route.abort());
    // the default buffer is smaller than the number of modules the dev server serves (see moduleUrl)
    await context.addInitScript(() => performance.setResourceTimingBufferSize(10_000));
    await use(context);
    if (!allowPageErrors) expect(pageErrors, "uncaught page errors").toEqual([]);
  },

  openApp: async ({ page, context }, use, testInfo) => {
    await use(async ({ seed, language = "en", storage = {}, path = "/", waitForShell = true } = {}) => {
      const entries: Record<string, string | null> = {
        "tumbleweed-lang": language,
        "tumbleweed-drive-connect-dismissed": "true",
        ...(seed && { [LOCAL_STORAGE_KEY]: JSON.stringify(seed) }),
        ...storage,
      };
      await context.addInitScript(
        ({ entries, seededKey }) => {
          // popups (about:blank, blob:) have no storage of their own
          if (!location.protocol.startsWith("http") || localStorage.getItem(seededKey)) return;
          localStorage.setItem(seededKey, "1");
          for (const [key, value] of Object.entries(entries)) if (value !== null) localStorage.setItem(key, value);
        },
        { entries, seededKey: SEEDED_KEY }
      );
      await page.goto(path);
      if (!waitForShell) return;
      await expect(SHELLS[testInfo.project.name](page)).toBeVisible();
      await waitUntilLoaded(page);
    });
  },

  waitForSaved: async ({ page }, use) => {
    await use(() => waitUntilSaved(page));
  },

  reloadApp: async ({ page }, use, testInfo) => {
    await use(async () => {
      await waitUntilSaved(page);
      await page.reload();
      await expect(SHELLS[testInfo.project.name](page)).toBeVisible();
      await waitUntilLoaded(page);
    });
  },
});
