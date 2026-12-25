import { defineConfig, devices } from "@playwright/test";

const SUITE = /\/tests\/e2e\/suite\//;
// Google features exist only on a server started with a client id: these specs have their own (tests/e2e/suite/google.ts).
const GOOGLE_SPECS = /\/google\.spec\.ts/;
// The Dev sticker shows only on a server started with VITE_DEV_SITE=1: these specs have their own too.
const DEV_SITE_SPECS = /\/dev-site\.spec\.ts/;
// The built site (landing page at the root, app under /app/, demo under /demo/) has its own server, which makes the production build first.
const SITE_SPECS = /\/site(-demo)?\.spec\.ts/;
// E2E_PORT moves all four servers, so two checkouts can run the suite at the same time.
const PORT = Number(process.env.E2E_PORT ?? 5273);
const APP_URL = `http://localhost:${PORT}`;
const GOOGLE_URL = `http://localhost:${PORT + 10}`;
const DEV_SITE_URL = `http://localhost:${PORT + 20}`;
const SITE_URL = `http://localhost:${PORT + 30}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["list"], ["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: APP_URL,
    trace: "on-first-retry",
    headless: !process.env.HEADED,
    launchOptions: {
      slowMo: parseInt(process.env.SLOW_MO || "0"),
    },
  },
  webServer: [
    {
      command: `npm run dev -- --port ${PORT} --strictPort`,
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${PORT + 10} --strictPort`,
      env: { VITE_GOOGLE_CLIENT_ID: "e2e-fake-client-id" },
      url: GOOGLE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${PORT + 20} --strictPort`,
      env: { VITE_DEV_SITE: "1" },
      url: DEV_SITE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run build && npm run preview -- --base / --outDir dist --port ${PORT + 30} --strictPort`,
      url: SITE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
  ],
  projects: [
    {
      name: "chromium",
      testIgnore: SUITE,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      testIgnore: SUITE,
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      testIgnore: SUITE,
      use: { ...devices["Desktop Safari"] },
    },
    {
      name: "mobile-chrome",
      testMatch: /mobile-.+\.spec\.ts/,
      testIgnore: SUITE,
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "suite-desktop",
      testMatch: /\/suite\/desktop\/.+\.spec\.ts/,
      testIgnore: [GOOGLE_SPECS, DEV_SITE_SPECS, SITE_SPECS],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "suite-phone",
      testMatch: /\/suite\/phone\/.+\.spec\.ts/,
      testIgnore: [GOOGLE_SPECS, DEV_SITE_SPECS, SITE_SPECS],
      use: { ...devices["Pixel 7"] },
    },
    {
      name: "suite-short",
      testMatch: /\/suite\/short\/.+\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 844, height: 390 } },
    },
    {
      name: "suite-desktop-google",
      testMatch: /\/suite\/desktop\/google\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: GOOGLE_URL },
    },
    {
      name: "suite-phone-google",
      testMatch: /\/suite\/phone\/google\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: GOOGLE_URL },
    },
    {
      name: "suite-desktop-dev-site",
      testMatch: /\/suite\/desktop\/dev-site\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: DEV_SITE_URL },
    },
    {
      name: "suite-phone-dev-site",
      testMatch: /\/suite\/phone\/dev-site\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: DEV_SITE_URL },
    },
    {
      name: "suite-desktop-safari-demo",
      testMatch: /\/suite\/desktop\/demo\.spec\.ts/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "suite-phone-safari-demo",
      testMatch: /\/suite\/phone\/demo\.spec\.ts/,
      use: { ...devices["iPhone 14"], viewport: devices["Pixel 7"].viewport },
    },
    {
      name: "suite-desktop-site",
      testMatch: /\/suite\/desktop\/site(-demo)?\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: SITE_URL },
    },
    {
      name: "suite-phone-site",
      testMatch: /\/suite\/phone\/site-demo\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: SITE_URL },
    },
    {
      name: "suite-desktop-safari-site",
      testMatch: /\/suite\/desktop\/site-demo\.spec\.ts/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 }, baseURL: SITE_URL },
    },
    {
      name: "suite-phone-safari-site",
      testMatch: /\/suite\/phone\/site-demo\.spec\.ts/,
      use: { ...devices["iPhone 14"], viewport: devices["Pixel 7"].viewport, baseURL: SITE_URL },
    },
  ],
});
