import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { ANALYTICS_CONSENT_KEY, ANALYTICS_CONSENT_VERSION } from "../../../src/lib/analyticsConsent";
import { LOCAL_STORAGE_KEY } from "../../../src/lib/localStorageUtils";
import { savedRoster } from "./demo";
import { test as base, expect } from "./fixtures";

// The app of the built site, on a server of its own that can release a new version under an open tab.

const NEW_VERSION = '<meta name="suite-version" content="2">';

interface UpdatingSite {
  appUrl: string;
  /** From now on the server has a new version: another worker, and a page marked as new. */
  release(): void;
}

export const test = base.extend<{ site: UpdatingSite }>({
  site: async ({ baseURL }, use) => {
    let released = false;
    const server = createServer(async (request, response) => {
      try {
        const answer = await fetch(new URL(request.url!, baseURL));
        const path = new URL(request.url!, baseURL).pathname;
        let body = Buffer.from(await answer.arrayBuffer());
        if (released && path === "/app/sw.js") {
          body = Buffer.from(body.toString().replace(/(url:"index\.html",revision:")[^"]+/, "$1suite-version-2"));
        } else if (released && /^\/app\/(index\.html)?$/.test(path)) {
          body = Buffer.from(body.toString().replace("</head>", `${NEW_VERSION}</head>`));
        }
        response.writeHead(answer.status, { "Content-Type": answer.headers.get("content-type") ?? "", "Cache-Control": "no-cache" });
        response.end(body);
      } catch {
        response.destroy();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
    const { port } = server.address() as AddressInfo;
    await use({ appUrl: `http://localhost:${port}/app/`, release: () => (released = true) });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  },
});

const isNewVersion = (page: Page) => page.locator('meta[name="suite-version"]').count();
const notice = (page: Page) => page.getByTestId("app-update-notice");
const storedRoster = (page: Page) =>
  page.evaluate(
    (key) =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("tumbleweed");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const read = open.result.transaction("kv").objectStore("kv").get(key);
          read.onsuccess = () => {
            open.result.close();
            resolve(read.result?.data ?? "");
          };
        };
      }),
    LOCAL_STORAGE_KEY
  );

/** A first visit with a saved roster; returns once the worker controls the tab. */
async function firstVisit(page: Page, url: string, language: string) {
  await page.addInitScript(
    ({ key, seed, language, consentKey, consent }) => {
      if (localStorage.getItem("tumbleweed-lang")) return;
      localStorage.setItem("tumbleweed-lang", language);
      localStorage.setItem("tumbleweed-drive-connect-dismissed", "true");
      localStorage.setItem(consentKey, consent);
      localStorage.setItem(key, seed);
    },
    {
      key: LOCAL_STORAGE_KEY,
      seed: JSON.stringify(savedRoster()),
      language,
      consentKey: ANALYTICS_CONSENT_KEY,
      consent: JSON.stringify({ version: ANALYTICS_CONSENT_VERSION, visits: false, usage: false }),
    }
  );
  await page.goto(url);
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await expect.poll(() => storedRoster(page)).toContain("Terrace");
}

async function findUpdate(page: Page) {
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  await expect(notice(page)).toBeVisible();
  expect(await isNewVersion(page)).toBe(0);
}

async function expectNewVersionWithRoster(page: Page) {
  await expect.poll(() => isNewVersion(page)).toBe(1);
  await expect(page.getByText("Terrace").first()).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  expect(await storedRoster(page)).toContain("Terrace");
}

export function refreshTests(language: "en" | "he") {
  const refresh = (page: Page) => notice(page).getByRole("button", { name: language === "he" ? "רענון" : "Refresh" });

  test("Refresh opens the new version in a tab open since the first visit", async ({ page, site }) => {
    await firstVisit(page, site.appUrl, language);
    site.release();
    await findUpdate(page);
    await refresh(page).click();
    await expectNewVersionWithRoster(page);
  });

  test("Refresh opens the new version in every open tab", async ({ page, context, site }) => {
    await firstVisit(page, site.appUrl, language);
    await page.reload();
    const other = await context.newPage();
    await other.goto(site.appUrl);
    await expect(other.getByText("Terrace").first()).toBeVisible();
    site.release();
    await findUpdate(page);
    await refresh(page).click();
    await expectNewVersionWithRoster(page);
    await expectNewVersionWithRoster(other);
  });

  test("Refresh reloads when a part of the app is missing and no new version is waiting", async ({ page, site }) => {
    await firstVisit(page, site.appUrl, language);
    await page.evaluate(() => window.dispatchEvent(new Event("vite:preloadError", { cancelable: true })));
    const reloaded = page.waitForEvent("load");
    await refresh(page).click();
    await reloaded;
    await expect(page.getByText("Terrace").first()).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });
}
