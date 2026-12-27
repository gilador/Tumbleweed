// Completes a build with the landing page (landing/) and the demo's own copy of the app page. The demo is outside
// /app/ because the app's installed service worker, maybe older than the demo, answers every page load in there.
//   add-landing-page.mjs                    dist/: the landing page and the domain file at the root, the app in app/
//   add-landing-page.mjs /tumbleweed-dev/   dist-dev/, served there: the app at the root, the landing page and the speed check in site/
import { cpSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const core = new URL("../", import.meta.url);
const landing = new URL("landing/", core);
const devBase = process.argv[2];

// The PostHog key is never in the source: it comes from the same place as the app's (environment or .env).
function addAnalyticsKey(page) {
  const { VITE_POSTHOG_KEY: key, VITE_POSTHOG_HOST: host, VITE_DEV_SITE: devSite } = loadEnv("production", fileURLToPath(core), "VITE_");
  if (!key) return;
  const EMPTY = '<script data-key="" data-host="" data-env="">';
  const html = readFileSync(page, "utf8");
  if (!html.includes(EMPTY)) throw new Error("landing/index.html has no place for the PostHog key");
  // The app's counterpart is analyticsEnv in src/lib/analyticsOptions.ts. No "local": the dev server has no landing page.
  const env = devSite === "1" ? "dev" : "prod";
  writeFileSync(page, html.replace(EMPTY, () => `<script data-key="${key}" data-host="${host || "https://eu.i.posthog.com"}" data-env="${env}">`));
}

if (devBase) {
  const base = `/${devBase.replace(/^\/+|\/+$/g, "")}/`;
  const dist = new URL("dist-dev/", core);
  cpSync(new URL("index.html", dist), new URL("demo/index.html", dist));
  cpSync(landing, new URL("site/", dist), { recursive: true });
  rmSync(new URL("site/CNAME", dist));
  // The speed check goes there too: an installed service worker answers every other address with the app.
  renameSync(new URL("speed-check.html", dist), new URL("site/speed-check.html", dist));
  const page = new URL("site/index.html", dist);
  writeFileSync(page, readFileSync(page, "utf8").replaceAll('"/app/', `"${base}`).replaceAll('"/demo/', `"${base}demo/`));
  addAnalyticsKey(page);
} else {
  const dist = new URL("dist/", core);
  cpSync(landing, dist, { recursive: true });
  cpSync(new URL("app/index.html", dist), new URL("demo/index.html", dist));
  addAnalyticsKey(new URL("index.html", dist));
}
