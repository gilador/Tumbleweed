import { defineConfig, loadEnv, transformWithEsbuild, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";
import fs from "fs";
import pkg from "./package.json" with { type: "json" };
import { readBuildId } from "./buildId";
import { noUnderscoreFiles, safeFileName } from "./buildFileNames";

// Pyodide finds its runtime files by name next to each other: the build keeps their names in one
// folder (src/chat/model/engineAssetUrls.ts imports them with ?url).
const PYODIDE_FILES = new Set(["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]);
const PYODIDE_DIR = `assets/pyodide-${pkg.dependencies.pyodide.replace(/[^0-9.]/g, "")}`;

/**
 * The assistant's model is unloaded when unused, and each load reads the runtimes again: once used, they are kept,
 * so that it also wakes without a connection. Their addresses change with their version. 5 Pyodide files and 2 builds of
 * wllama are in use at most; older ones are dropped. The pattern is written into the service worker as it is.
 */
const engineRuntimeCache = {
  urlPattern: /\/assets\/(pyodide-[\d.]+\/[^/?]+|wllama-[^/?]+\.wasm)$/,
  handler: "CacheFirst" as const,
  options: { cacheName: "assistant-runtime", expiration: { maxEntries: 8 } },
};

const MODEL_ROUTE = "/__model/";
const CONTENT_TYPES: Record<string, string> = { ".gguf": "application/octet-stream", ".bin": "application/octet-stream" };

/**
 * Dev server only: serves the free-text model file from FREE_TEXT_MODEL_DIR (outside the repository)
 * at <base>__model/<file>, with Content-Length, ETag and single HTTP ranges (wllama downloads big
 * files in parts). Only plain file names inside that folder; anything else is refused.
 */
function freeTextModelDir(dir: string | undefined, base: string): Plugin {
  return {
    name: "free-text-model-dir",
    apply: "serve",
    configureServer(server) {
      if (!dir) return;
      const root = path.resolve(dir);
      const prefixes = [base.replace(/\/$/, "") + MODEL_ROUTE, MODEL_ROUTE];
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        const prefix = prefixes.find((p) => url.startsWith(p));
        if (!prefix) return next();
        const fail = (code: number, text: string) => {
          res.statusCode = code;
          res.setHeader("Content-Type", "text/plain; charset=utf-8");
          res.end(text);
        };
        if (req.method !== "GET" && req.method !== "HEAD") return fail(405, "method not allowed");
        let name: string;
        try {
          name = decodeURIComponent(url.slice(prefix.length));
        } catch {
          return fail(400, "bad path");
        }
        if (!name || name.startsWith(".") || /[/\\\0]/.test(name) || name.includes("..")) return fail(403, "forbidden");
        const file = path.resolve(root, name);
        const rel = path.relative(root, file);
        if (rel.startsWith("..") || path.isAbsolute(rel) || rel.includes(path.sep)) return fail(403, "forbidden");
        let stat: fs.Stats;
        try {
          stat = fs.statSync(file);
        } catch {
          return fail(404, "not found");
        }
        if (!stat.isFile()) return fail(404, "not found");
        const size = stat.size;
        const etag = `"${size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("ETag", etag);
        res.setHeader("Last-Modified", stat.mtime.toUTCString());
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Content-Type", CONTENT_TYPES[path.extname(name).toLowerCase()] ?? "application/octet-stream");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        let start = 0;
        let end = size - 1;
        const range = req.headers.range;
        const ifRange = req.headers["if-range"];
        if (range && (!ifRange || ifRange === etag)) {
          const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
          if (!m || (m[1] === "" && m[2] === "")) {
            res.setHeader("Content-Range", `bytes */${size}`);
            return fail(416, "range not satisfiable");
          }
          if (m[1] === "") {
            start = Math.max(0, size - parseInt(m[2], 10));
          } else {
            start = parseInt(m[1], 10);
            end = m[2] === "" ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
          }
          if (start >= size || start > end) {
            res.setHeader("Content-Range", `bytes */${size}`);
            return fail(416, "range not satisfiable");
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
        } else {
          res.statusCode = 200;
        }
        res.setHeader("Content-Length", String(end - start + 1));
        if (req.method === "HEAD" || size === 0) return res.end();
        const stream = fs.createReadStream(file, { start, end });
        stream.on("error", () => res.destroy());
        res.on("close", () => stream.destroy());
        stream.pipe(res);
      });
    },
  };
}

const COI_SW_FILE = "coi-sw.js";

/** One self-contained TS file (no imports) as a classic script; `call` runs on the global it defines. */
async function standaloneScript(file: string, globalName: string, call: string): Promise<string> {
  const source = fs.readFileSync(path.resolve(__dirname, file), "utf8");
  const out = await transformWithEsbuild(source, file, { format: "iife", globalName, target: "es2020", minify: true });
  return `${out.code.trim()}\n${globalName}.${call};\n`;
}

/**
 * VITE_COI=1 builds only: cross-origin isolation on static hosting. Emits
 * coi-sw.js (src/coi/coiServiceWorker.ts), which the workbox service worker imports to add COOP /
 * COEP to its responses, and inlines the reload-once bootstrap (src/coi/coiBootstrap.ts) into
 * index.html ahead of the app. Without the flag this plugin is not added at all.
 */
function coiShim(): Plugin {
  return {
    name: "coi-shim",
    apply: "build",
    async transformIndexHtml() {
      const code = await standaloneScript("src/coi/coiBootstrap.ts", "__twCoiBoot", "startCoiBootstrap()");
      // end of <head> (meta charset stays in the first 1024 bytes); still runs before the deferred app module
      return [{ tag: "script", attrs: { id: "coi-bootstrap" }, children: code, injectTo: "head" }];
    },
    async generateBundle() {
      const code = await standaloneScript("src/coi/coiServiceWorker.ts", "__twCoiSw", "installCoi(self)");
      this.emitFile({ type: "asset", fileName: COI_SW_FILE, source: code });
    },
  };
}

const DEV_ICON_DIR = path.resolve(__dirname, "scripts/dev-site/icons");

/**
 * VITE_DEV_SITE=1 builds only (the dev-preview site): swaps the PWA icons for the "DEV"-stickered ones in
 * scripts/dev-site/icons (regenerate with make-dev-icons.swift) and adds " Dev" to the page title.
 * writeBundle runs after Vite copied public/ and before vite-plugin-pwa's closeBundle builds the
 * service worker, so the precache revisions are those of the stickered files.
 */
function devSiteBranding(): Plugin {
  let outDir = "";
  return {
    name: "dev-site-branding",
    apply: "build",
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml: (html) => html.replace("<title>Tumbleweed</title>", "<title>Tumbleweed Dev</title>"),
    writeBundle() {
      for (const name of fs.readdirSync(DEV_ICON_DIR).filter((f) => f.endsWith(".png"))) {
        fs.copyFileSync(path.join(DEV_ICON_DIR, name), path.join(outDir, name));
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // The dev-preview site is built with VITE_BASE_PATH / TW_OUT_DIR; the defaults are the production values.
  const base = `/${(process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || "/app/").replace(/^\/+|\/+$/g, "")}/`;
  const outDir = process.env.TW_OUT_DIR || "dist/app";
  // Cross-origin isolation (multi-threaded WASM for the free-text model) is opt-in in dev: COOP
  // same-origin cuts the Google sign-in popup off from the page. FREE_TEXT_ISOLATE=1 turns it on.
  const isolate = command === "serve" && env.FREE_TEXT_ISOLATE === "1";
  // The built counterpart, through the service worker (coiShim): VITE_COI=1, opt-in for the dev-preview
  // site (scripts/deploy-dev.sh). Never in the production build, for the same sign-in reason.
  const coi = command === "build" && (process.env.VITE_COI || env.VITE_COI) === "1";
  // VITE_DEV_SITE=1: the header's "Dev" sticker, in builds also the title, name and icons; set by scripts/deploy-dev.sh.
  const devSite = (process.env.VITE_DEV_SITE || env.VITE_DEV_SITE) === "1";
  const buildId = readBuildId();
  return {
    define: {
      APP_VERSION: JSON.stringify(pkg.version),
      __APP_VERSION__: JSON.stringify(pkg.version),
      __BUILD_ID__: JSON.stringify(buildId),
      __COI_BUILD__: JSON.stringify(coi),
      __DEV_SITE_BUILD__: JSON.stringify(devSite),
    },
    plugins: [
      react(),
      ...(command === "serve" ? [freeTextModelDir(env.FREE_TEXT_MODEL_DIR || undefined, base)] : []),
      ...(coi ? [coiShim()] : []),
      ...(devSite ? [devSiteBranding()] : []),
      VitePWA({
        registerType: "prompt",
        // The app registers from virtual:pwa-register. Do not also inject registerSW.js.
        injectRegister: false,
        // dev site: the icons are precached by the glob below (after the swap), not hashed from public/
        ...(devSite ? { includeManifestIcons: false } : {}),
        manifest: {
          name: devSite ? "Tumbleweed Dev" : "Tumbleweed",
          short_name: devSite ? "Tumbleweed Dev" : "Tumbleweed",
          description: "Shift scheduling manager",
          theme_color: "#1e293b",
          background_color: "#ffffff",
          display: "standalone",
          start_url: base,
          scope: base,
          icons: [
            {
              src: "pwa-192x192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
            },
            {
              src: "pwa-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        workbox: {
          globPatterns: ["**/*.{js,css,html,svg,png,wasm}"],
          // the HiGHS solver wasm (~4 MB) is precached so auto-assign works offline
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          // the free-text engine's runtimes (Pyodide, wllama: ~10 MB wasm each) load on demand only (engineRuntimeCache)
          globIgnores: [`${PYODIDE_DIR}/**`, "**/wllama-*.wasm", ...(devSite ? ["speed-check.html"] : []), ...(coi ? [COI_SW_FILE] : [])],
          // Prompt keeps the new worker waiting (skipWaiting stays off until Refresh). clientsClaim
          // is on for every build so that Refresh takes every open tab.
          clientsClaim: true,
          // the dev site's demo and landing page (scripts/add-landing-page.mjs) are inside the worker's scope
          ...(devSite ? { navigateFallbackDenylist: [new RegExp(`^${base}(demo|site)/`)] } : {}),
          ...(coi
            ? {
                // before workbox's own fetch listener: wraps its answers with the isolation headers
                importScripts: [COI_SW_FILE],
                // same-origin GETs workbox does not precache (Pyodide, wllama wasm) go through the
                // worker too, so they carry the headers as well; other origins are left alone
                runtimeCaching: [engineRuntimeCache, { urlPattern: ({ sameOrigin }) => sameOrigin, handler: "NetworkOnly" as const }],
              }
            : { runtimeCaching: [engineRuntimeCache] }),
        },
      }),
      noUnderscoreFiles(),
    ],
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    base,
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        // the speed check (docs/speed-check.md) is a page of the dev site only
        ...(devSite ? { input: ["index.html", "speed-check.html"] } : {}),
        output: {
          sanitizeFileName: safeFileName,
          assetFileNames: (info: { name?: string; names?: string[] }) => {
            const name = info.names?.[0] ?? info.name ?? "";
            return PYODIDE_FILES.has(name) ? `${PYODIDE_DIR}/[name][extname]` : "assets/[name]-[hash][extname]";
          },
        },
      },
    },
    worker: {
      // the planner worker loads Pyodide, which refuses classic workers
      format: "es" as const,
      rollupOptions: { output: { sanitizeFileName: safeFileName } },
    },
    optimizeDeps: {
      // served as they are: Pyodide finds its files relative to itself; wllama has no dependencies, and
      // leaving it out keeps the first engine load from re-optimizing (a full page reload)
      exclude: ["pyodide", "@wllama/wllama"],
    },
    server: {
      port: 5273,
      host: true,
      ...(isolate
        ? { headers: { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "credentialless" } }
        : {}),
    },
  };
});
