// Completes a build with the landing page (landing/) and the demo's own copy of the app page. The demo is outside
// /app/ because the app's installed service worker, maybe older than the demo, answers every page load in there.
//   add-landing-page.mjs                    dist/: the landing page and the domain file at the root, the app in app/
//   add-landing-page.mjs /tumbleweed-dev/   dist-dev/, served there: the app at the root, the landing page in site/
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const core = new URL("../", import.meta.url);
const landing = new URL("landing/", core);
const devBase = process.argv[2];

if (devBase) {
  const base = `/${devBase.replace(/^\/+|\/+$/g, "")}/`;
  const dist = new URL("dist-dev/", core);
  cpSync(new URL("index.html", dist), new URL("demo/index.html", dist));
  cpSync(landing, new URL("site/", dist), { recursive: true });
  rmSync(new URL("site/CNAME", dist));
  const page = new URL("site/index.html", dist);
  writeFileSync(page, readFileSync(page, "utf8").replaceAll('"/app/', `"${base}`).replaceAll('"/demo/', `"${base}demo/`));
} else {
  const dist = new URL("dist/", core);
  cpSync(landing, dist, { recursive: true });
  cpSync(new URL("app/index.html", dist), new URL("demo/index.html", dist));
}
