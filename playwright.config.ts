import { defineConfig, devices } from "@playwright/test";

const SUITE = /\/tests\/e2e\/suite\//;
// Google features exist only on a server started with a client id: these specs have their own (tests/e2e/suite/google.ts).
const GOOGLE_SPECS = /\/google\.spec\.ts/;
// The Dev sticker shows only on a server started with VITE_DEV_SITE=1: these specs have their own too.
const DEV_SITE_SPECS = /\/dev-site(-analytics|-speed-check)?\.spec\.ts/;
// The built site (landing page at the root, app under /app/, demo under /demo/) has its own server, which makes the production build first.
const SITE_SPECS = /\/site(-analytics|-demo|-update)?\.spec\.ts/;
// The app with a (fake) PostHog key, and a client id for its Drive tests: these specs have their own server too.
const ANALYTICS_SPECS = /\/analytics\.spec\.ts/;
// E2E_PORT moves all five servers, so two checkouts can run the suite at the same time.
const PORT = Number(process.env.E2E_PORT ?? 5273);
const APP_URL = `http://localhost:${PORT}`;
const GOOGLE_URL = `http://localhost:${PORT + 10}`;
const DEV_SITE_URL = `http://localhost:${PORT + 20}`;
const SITE_URL = `http://localhost:${PORT + 30}`;
const ANALYTICS_URL = `http://localhost:${PORT + 40}`;
const FAKE_POSTHOG_KEY = "phc_test";
// Set on the servers without analytics, so that a real key in .env.local never reaches a test.
const NO_KEY = { VITE_POSTHOG_KEY: "" };
// Coming back to the tab always checks Drive there. The analytics server keeps the app's own interval, and tests it.
const ALWAYS_CHECK_DRIVE = { VITE_DRIVE_CHECK_INTERVAL_MS: "0" };
const slowMo = parseInt(process.env.SLOW_MO || "0");
// Servers with a key: the browser cannot find PostHog at all, whatever a test forgets to intercept.
// Chrome only: on the Safari engine the fixtures block it (tests/e2e/suite/fixtures.ts).
const NO_POSTHOG = { slowMo, args: ["--host-resolver-rules=MAP *.posthog.com ~NOTFOUND"] };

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
    launchOptions: { slowMo },
  },
  webServer: [
    {
      command: `npm run dev -- --port ${PORT} --strictPort`,
      env: NO_KEY,
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${PORT + 10} --strictPort`,
      env: { ...NO_KEY, ...ALWAYS_CHECK_DRIVE, VITE_GOOGLE_CLIENT_ID: "e2e-fake-client-id" },
      url: GOOGLE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run dev -- --port ${PORT + 20} --strictPort`,
      env: { VITE_DEV_SITE: "1", VITE_POSTHOG_KEY: FAKE_POSTHOG_KEY },
      url: DEV_SITE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `npm run build && npm run preview -- --base / --outDir dist --port ${PORT + 30} --strictPort`,
      env: { VITE_POSTHOG_KEY: FAKE_POSTHOG_KEY },
      url: SITE_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 240_000,
    },
    {
      command: `npm run dev -- --port ${PORT + 40} --strictPort`,
      env: { VITE_POSTHOG_KEY: FAKE_POSTHOG_KEY, VITE_GOOGLE_CLIENT_ID: "e2e-fake-client-id" },
      url: ANALYTICS_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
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
      testIgnore: [GOOGLE_SPECS, DEV_SITE_SPECS, SITE_SPECS, ANALYTICS_SPECS],
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "suite-phone",
      testMatch: /\/suite\/phone\/.+\.spec\.ts/,
      testIgnore: [GOOGLE_SPECS, DEV_SITE_SPECS, SITE_SPECS, ANALYTICS_SPECS],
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
      testMatch: /\/suite\/desktop\/dev-site(-analytics|-speed-check)?\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: DEV_SITE_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-phone-dev-site",
      testMatch: /\/suite\/phone\/dev-site(-speed-check)?\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: DEV_SITE_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-desktop-safari-share",
      testMatch: /\/suite\/desktop\/share\.spec\.ts/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "suite-phone-safari-share",
      testMatch: /\/suite\/phone\/share\.spec\.ts/,
      use: { ...devices["iPhone 14"], viewport: devices["Pixel 7"].viewport },
    },
    {
      name: "suite-desktop-safari-assistant",
      testMatch: /\/suite\/desktop\/assistant-memory\.spec\.ts/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "suite-phone-safari-assistant",
      testMatch: /\/suite\/phone\/assistant-memory\.spec\.ts/,
      use: { ...devices["iPhone 14"], viewport: devices["Pixel 7"].viewport },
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
      testMatch: /\/suite\/desktop\/site(-analytics|-demo|-update)?\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: SITE_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-desktop-analytics",
      testMatch: /\/suite\/desktop\/analytics\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, baseURL: ANALYTICS_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-phone-analytics",
      testMatch: /\/suite\/phone\/analytics\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: ANALYTICS_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-phone-site",
      testMatch: /\/suite\/phone\/site-(demo|update)\.spec\.ts/,
      use: { ...devices["Pixel 7"], baseURL: SITE_URL, launchOptions: NO_POSTHOG },
    },
    {
      name: "suite-desktop-safari-site",
      testMatch: /\/suite\/desktop\/site-(demo|update)\.spec\.ts/,
      use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 }, baseURL: SITE_URL },
    },
    {
      name: "suite-phone-safari-site",
      testMatch: /\/suite\/phone\/site-(demo|update)\.spec\.ts/,
      use: { ...devices["iPhone 14"], viewport: devices["Pixel 7"].viewport, baseURL: SITE_URL },
    },
  ],
});
