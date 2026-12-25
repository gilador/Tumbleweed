import type { BrowserContext, FrameLocator, Page } from "@playwright/test";
import { LOCAL_STORAGE_KEY } from "../../../src/lib/localStorageUtils";
import { expect } from "./fixtures";
import { solvableRoster } from "./seeds";

// The "try it" demo (src/lib/demoMode.ts): its address, a saved roster it must not touch, and what the browser really holds.

export const DEMO = "/app/?demo=1&lang=en";
export const HEBREW_DEMO = "/app/?demo=1&lang=he";
/** Its address on the built site. */
export const siteDemo = (lang: string) => `/demo/?demo=1&lang=${lang}`;
export const ACCOUNT = { name: "Dana Cohen", email: "dana@example.test", picture: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };

/** The visitor's own roster; no name is also in the demo. */
const SAVED_NAMES = ["Harper", "Zoe", "Oscar", "Ruby", "Terrace", "Garden", "Summer rota"];
export const savedRoster = () =>
  solvableRoster({ name: "Summer rota", staff: ["Harper", "Zoe", "Oscar", "Ruby"], posts: ["Terrace", "Garden"] });

const FORBIDDEN_HOSTS = /(^|\.)(huggingface\.co|googleapis\.com|accounts\.google\.com)$/;

/** Addresses `page` asks for (its frames too) that the demo must never contact, filled as they come. */
export function forbiddenRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (FORBIDDEN_HOSTS.test(new URL(request.url()).hostname)) urls.push(request.url());
  });
  return urls;
}

/** 40 characters, and what the demo keeps of them. */
export const LONG_NAME = "Alexandria Montgomery of the Riverside Ba";
export const CLIPPED_NAME = LONG_NAME.slice(0, 30);

type App = Page | FrameLocator;
export const demoBar = (app: App) => app.getByTestId("demo-bar");
export const message = (app: App) => app.getByTestId("demo-message");

/** The full-app message is open and starts with this line; closes it. */
export async function expectMessage(app: App, firstLine: string) {
  await expect(message(app).getByRole("heading")).toHaveText(firstLine);
  await expect(message(app)).toContainText("The full app has no limits, sharing, and the assistant that builds the roster from your own words");
  await message(app).getByRole("button", { name: "Back to the demo" }).click();
  await expect(message(app)).toBeHidden();
}

/** Presses "Open the full app" in the framed demo, from its bar and from its message: each time a new tab, and the frame stays. */
export async function expectFullAppInNewTabs(page: Page, app: FrameLocator, openMessage: () => Promise<void>) {
  const frameUrl = () => page.frames()[1].url();
  const before = frameUrl();
  const press = async (link: ReturnType<App["getByRole"]>) => {
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await expect(tab).toHaveURL(/\/app\/\?lang=en$/);
    await expect(tab.getByTestId("demo-bar")).toHaveCount(0);
    await tab.close();
    expect(frameUrl()).toBe(before);
  };
  await press(demoBar(app).getByRole("link", { name: "Open the full app" }));
  await openMessage();
  await press(message(app).getByRole("link", { name: "Open the full app" }));
}

// outside /app/, where an installed service worker would answer instead of the route
const BLANK = "/suite-blank.html";
const HOST = "/suite-host.html";

async function openHtml(page: Page, path: string, body: string) {
  await page.route(`**${path}`, (route) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><body>${body}</body>` }));
  await page.goto(path);
}

/** A page of the same site with the app at `src` in a frame that fills it; returns the frame. */
export async function openFramed(page: Page, src: string) {
  const style = "position:fixed;inset:0;width:100%;height:100%;border:0";
  await openHtml(page, HOST, `<iframe id="app" style="${style}" src="${src}"></iframe>`);
  return page.frameLocator("#app");
}

/** Leaves the app, then reads all the site really stores: every localStorage key and every database. */
export async function storedData(page: Page) {
  await openHtml(page, BLANK, "");
  return page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const databases: Record<string, string> = {};
    for (const { name } of await indexedDB.databases()) {
      const db = await done(indexedDB.open(name!));
      for (const storeName of Array.from(db.objectStoreNames)) {
        const store = db.transaction(storeName).objectStore(storeName);
        const [keys, values] = await Promise.all([done(store.getAllKeys()), done(store.getAll())]);
        keys.forEach((key, i) => (databases[`${name}/${storeName}/${key}`] = JSON.stringify(values[i])));
      }
      db.close();
    }
    const local = Object.fromEntries(Object.entries(localStorage).sort(([a], [b]) => (a < b ? -1 : 1)));
    return { databases, local };
  });
}

/** Leaves the app and checks that its roster really is in the database; returns all the site stores. */
export async function savedData(page: Page) {
  const stored = await storedData(page);
  expect(stored.databases[`tumbleweed/kv/${LOCAL_STORAGE_KEY}`]).toContain("Terrace");
  return stored;
}

export async function expectNoSavedNames(page: Page) {
  const text = await page.locator("body").innerText();
  expect(SAVED_NAMES.filter((name) => text.includes(name))).toEqual([]);
}

/** A sign-in in the real app's tab `real`, seen by `witness`, another real tab: it asks Google who signed in. */
export async function signInElsewhere(context: BrowserContext, real: Page, witness: Page) {
  await context.route("https://www.googleapis.com/**", (route) =>
    route.request().url().includes("userinfo") ? route.fulfill({ json: ACCOUNT }) : route.abort()
  );
  const asked = forbiddenRequests(witness);
  await real.evaluate(() => localStorage.setItem("tumbleweed_google_access_token", "a-real-token"));
  await expect.poll(() => asked.some((url) => url.includes("userinfo"))).toBe(true);
}

/**
 * On the built site: a visitor with a saved roster, whose installed service worker answers every address under
 * /app/ with an old release that knows no demo. Returns all the site stores.
 */
export async function installOldRelease(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        if (!new URL(request.url).pathname.endsWith("/index.html")) continue;
        await cache.put(request, new Response("<h1>Old release</h1>", { headers: { "Content-Type": "text/html" } }));
      }
    }
  });
  await page.goto(DEMO);
  await expect(page.getByRole("heading")).toHaveText("Old release");
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const stored = await storedData(page);
  expect(JSON.stringify(stored)).toContain("Terrace");
  return stored;
}

/** The addresses of the service workers the page registers. Before openApp. */
export async function recordRegistrations(page: Page) {
  const urls: string[] = [];
  await page.exposeFunction("suiteRegistration", (url: string) => void urls.push(url));
  await page.addInitScript(() => {
    const target = window as typeof window & { suiteRegistration(url: string): void };
    const container = navigator.serviceWorker;
    const register = container.register.bind(container);
    container.register = (url, options) => {
      target.suiteRegistration(String(url));
      return register(url, options);
    };
  });
  return urls;
}
