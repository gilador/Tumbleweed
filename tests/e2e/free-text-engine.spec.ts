/**
 * Browser check of the free-text engine against the Mac run it must reproduce. Off by default:
 *
 *   FREE_TEXT_BROWSER_CHECK=1 npx playwright test free-text-engine --project=chromium
 *   (pnpm --filter @tumbleweed/core test:free-text-browser)
 *
 * Needs the dev server with the model configured (packages/core/.env.local) and the stored Mac
 * outputs (FREE_TEXT_MAC_RUNS, default /Users/gilador/tumbleweed/stage2/runs, read only).
 * Loads the app, runs the fresh2 rows of src/chat/model/__tests__/__fixtures__/freeTextParity.json
 * through engine.parse and engine.plan, and compares each raw output with what llama-server gave
 * on the Mac (run fix-dicta-v11-fresh2_{en,he}), the prompt token count with the Mac's (same chat
 * template, system prompt and input), and the planner's response with the Mac run's. Writes
 * test-results/free-text-engine-report.json. FREE_TEXT_BASE_URL overrides the app URL.
 *
 * Reference mode, FREE_TEXT_RUN_REFERENCE=<file>: rows, fixtures and every Mac value come from a
 * run-reference file (scripts/stage2/eval/export_run_reference.py, or a sample of it from
 * sample_run_reference.py) instead. It is a measurement, not a pass/fail check: it asserts only that
 * every row ran, nothing left the app's origin and no output had a thinking block. The page is the
 * dev server's origin without the app (the app would load a second engine of its own), and it is
 * reloaded once so that both the first load and the load from browser storage are timed. The browser
 * profile is a temporary folder on disk: the default throwaway profile cannot store the model file.
 *
 * FREE_TEXT_ROWS=<n> limits the rows; FREE_TEXT_ENGINE_REPORT=<path> moves the report.
 */
import { test as base, expect } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { isDeepStrictEqual } from "util";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = process.env.FREE_TEXT_MAC_RUNS ?? "/Users/gilador/tumbleweed/stage2/runs";
const BASE = process.env.FREE_TEXT_BASE_URL ?? "http://localhost:5273";
const FIXTURE = join(HERE, "..", "..", "src", "chat", "model", "__tests__", "__fixtures__", "freeTextParity.json");
const LIMIT = parseInt(process.env.FREE_TEXT_ROWS ?? "0", 10) || undefined;
const REFERENCE = process.env.FREE_TEXT_RUN_REFERENCE;
const REPORT = process.env.FREE_TEXT_ENGINE_REPORT ?? join(HERE, "..", "..", "test-results", "free-text-engine-report.json");

interface MacOut {
  raw: string;
  prompt_tokens: number | null;
  output_tokens: number | null;
  total_s: number | null;
}

interface Row {
  id: string;
  lang: string;
  run: string;
  fixture: unknown;
  sentence: string;
  mac: MacOut;
  macResponse: unknown;
}

interface Reference {
  fixtures: Record<string, Record<string, unknown>>;
  rows: {
    id: string;
    run: string;
    lang: string;
    sentence: string;
    fixture: string;
    waiting: unknown;
    raw: string;
    response: unknown;
    mac: Omit<MacOut, "raw">;
  }[];
}

function withWaiting(fixture: Record<string, unknown>, waiting: unknown): Record<string, unknown> {
  const copy = structuredClone(fixture);
  if (waiting !== null) copy.waiting_card = waiting;
  return copy;
}

function referenceRows(path: string): Row[] {
  const ref = JSON.parse(readFileSync(path, "utf8")) as Reference;
  return ref.rows.slice(0, LIMIT).map((r) => ({
    id: r.id,
    lang: r.lang,
    run: r.run,
    fixture: withWaiting(ref.fixtures[r.fixture], r.waiting),
    sentence: r.sentence,
    mac: { ...r.mac, raw: r.raw },
    macResponse: r.response,
  }));
}

// nearest-rank percentiles: the value at position ceil(p * n) of the sorted list (1-based)
function stats(values: number[]) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b);
  const rank = (p: number) => v[Math.ceil(p * v.length) - 1];
  return {
    n: v.length,
    median: rank(0.5),
    p90: rank(0.9),
    mean: v.reduce((a, x) => a + x, 0) / v.length,
    min: v[0],
    max: v[v.length - 1],
  };
}

interface Timed {
  s: number;
  plan_s: number | null;
  prompt_tokens?: number;
  cached_tokens?: number;
}

function timing(rows: Timed[]) {
  const both = (list: Timed[]) => ({
    parse_s: stats(list.map((x) => x.s)),
    parse_plus_plan_s: stats(list.map((x) => x.s + (x.plan_s ?? 0))),
  });
  const rest = rows.slice(1);
  const known = rest.filter((x) => x.cached_tokens !== undefined && x.prompt_tokens !== undefined);
  // at least half of the prompt reused: the same roster as the row before
  const reused = (x: Timed) => x.cached_tokens! >= x.prompt_tokens! / 2;
  return {
    first_row: rows[0] ? { s: rows[0].s, plan_s: rows[0].plan_s } : null,
    after_first: both(rest),
    prompt_reused: both(known.filter(reused)),
    prompt_not_reused: both(known.filter((x) => !reused(x))),
    cache_unknown: rest.length - known.length,
  };
}

interface Compared {
  identical: boolean;
  has_forms: boolean;
  mac_has_response: boolean;
  plan_same: boolean | null;
}

function counts(rows: Compared[]) {
  return {
    rows: rows.length,
    raw_identical: rows.filter((x) => x.identical).length,
    plan_compared: rows.filter((x) => x.plan_same !== null).length,
    plan_identical: rows.filter((x) => x.plan_same === true).length,
    plan_mac_no_response: rows.filter((x) => !x.mac_has_response).length,
    plan_browser_no_forms: rows.filter((x) => !x.has_forms).length,
  };
}

function countsBy<T extends Compared>(rows: T[], key: (x: T) => string) {
  const names = [...new Set(rows.map(key))].sort();
  return Object.fromEntries(names.map((n) => [n, counts(rows.filter((x) => key(x) === n))]));
}

// runs in the page: loads the engine and times each status phase
async function loadEngine() {
  await import(/* @vite-ignore */ "/app/src/chat/model/engineDevHook.ts");
  const ft = (window as any).__freeText;
  if (!ft?.engine) throw new Error("no engine: is VITE_FREE_TEXT_MODEL_URL set?");
  const t0 = performance.now();
  const marks: { phase: string; t: number }[] = [{ phase: "before_first_status", t: 0 }];
  let downloadedBytes = 0;
  const off = ft.engine.subscribe((s: { phase: string; loadedBytes?: number }) => {
    downloadedBytes = Math.max(downloadedBytes, s.loadedBytes ?? 0);
    if (marks[marks.length - 1].phase !== s.phase) marks.push({ phase: s.phase, t: performance.now() - t0 });
  });
  await ft.engine.load({ consent: true });
  off();
  const phases: Record<string, number> = {};
  marks.slice(0, -1).forEach((m, i) => (phases[m.phase] = marks[i + 1].t - m.t));
  return {
    // load() also waits for the old-model cleanup, which runs after "ready"
    ms: performance.now() - t0,
    ready_ms: marks.find((m) => m.phase === "ready")?.t ?? null,
    phases,
    downloadedBytes,
    status: ft.engine.status(),
    info: ft.info(),
    // llama.cpp's own lines about the device and the offload, to confirm the backend
    deviceLog: (ft.log() as string[]).filter((l) => /webgpu|offload|CPU_REPACK|model buffer/i.test(l)).slice(0, 12),
  };
}

function readJsonl(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

const test = REFERENCE
  ? base.extend({
      context: async ({ playwright, channel, headless, launchOptions, userAgent, viewport }, use) => {
        const profile = mkdtempSync(join(tmpdir(), "free-text-engine-"));
        const context = await playwright.chromium.launchPersistentContext(profile, {
          ...launchOptions,
          channel,
          headless,
          userAgent,
          viewport,
        });
        await use(context);
        await context.close();
        rmSync(profile, { recursive: true, force: true });
      },
    })
  : base;

// FREE_TEXT_WEBGPU=1: let headless Chromium hand out a WebGPU adapter (it has none by default)
// (the full Chromium in new-headless mode with the GPU on gets the Mac's Metal adapter; the headless
// shell only gets SwiftShader, which llama.cpp does not use)
if (process.env.FREE_TEXT_WEBGPU) {
  test.use({
    channel: "chromium",
    launchOptions: { args: ["--enable-unsafe-webgpu", "--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] },
  });
}

test.describe("free-text engine in the browser", () => {
  test.skip(!process.env.FREE_TEXT_BROWSER_CHECK, "set FREE_TEXT_BROWSER_CHECK=1 (needs the model and the Mac outputs)");

  test("parse + plan reproduce the Mac run", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "chromium only");
    test.setTimeout((REFERENCE ? 6 : 1) * 60 * 60 * 1000);
    const data = REFERENCE ? { rows: [], fixtures: {} } : JSON.parse(readFileSync(FIXTURE, "utf8"));
    const mac = new Map<string, MacOut>();
    const macResponse = new Map<string, unknown>();
    for (const set of REFERENCE ? [] : ["fresh2_en", "fresh2_he"]) {
      const dir = join(RUNS, `fix-dicta-v11-${set}`);
      test.skip(!existsSync(join(dir, "outputs.jsonl")), `no Mac outputs at ${dir}`);
      for (const o of readJsonl(join(dir, "outputs.jsonl"))) mac.set(o.id as string, o as unknown as MacOut);
      for (const r of readJsonl(join(dir, "results.jsonl"))) macResponse.set(r.id as string, r.response);
    }
    const repoRows = (): Row[] =>
      (data.rows as { id: string; set: string; fixture: string; waiting: unknown; sentence: string }[])
        .filter((r) => r.set.startsWith("fresh2_") && mac.has(r.id))
        .slice(0, LIMIT)
        .map((r) => ({
          id: r.id,
          lang: r.set.replace("fresh2_", ""),
          run: `fix-dicta-v11-${r.set}`,
          fixture: withWaiting(data.fixtures[r.fixture], r.waiting),
          sentence: r.sentence,
          mac: mac.get(r.id)!,
          macResponse: macResponse.get(r.id) ?? null,
        }));
    const rows = REFERENCE ? referenceRows(REFERENCE) : repoRows();
    expect(rows.length).toBeGreaterThanOrEqual(REFERENCE ? 1 : (LIMIT ?? 20));

    const origin = new URL(BASE).origin;
    const foreign: string[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (!u.startsWith(origin) && !u.startsWith("blob:") && !u.startsWith("data:")) foreign.push(u);
    });

    // the Vite HMR socket is answered here and never reaches the server, so an edit elsewhere in the
    // tree does not reload the page in the middle of the run
    await page.routeWebSocket(/./, () => undefined);
    if (REFERENCE) {
      // same origin and headers, but an empty document: only the engine under test is loaded
      await page.route(`${BASE}/app/`, async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: "<!doctype html><meta charset=utf-8><title>engine</title>" });
      });
    }
    await page.goto(`${BASE}/app/`);
    // nothing the engine does before this point: the requests that follow are the engine's
    foreign.length = 0;
    const load = await page.evaluate(loadEngine);
    expect(load.status).toEqual({ phase: "ready" });

    // the model file is now in the browser's storage: what a returning user waits for
    let loadCached: typeof load | null = null;
    if (REFERENCE) {
      const before = foreign.length;
      await page.reload();
      foreign.length = before;
      loadCached = await page.evaluate(loadEngine);
      expect(loadCached.status).toEqual({ phase: "ready" });
    }

    const cdp = await page.context().newCDPSession(page);
    const conditions = {
      browser_version: (await cdp.send("Browser.getVersion")).product,
      webgpu_flags: !!process.env.FREE_TEXT_WEBGPU,
      ...(await page.evaluate(() => ({
        userAgent: navigator.userAgent,
        hardwareConcurrency: navigator.hardwareConcurrency,
        crossOriginIsolated: self.crossOriginIsolated,
      }))),
      info: (loadCached ?? load).info,
    };

    const results: any[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const row of rows) {
      const run = page.evaluate(async ({ fixture, sentence }) => {
        const e = (window as any).__freeText.engine;
        const parsed = await e.parse(fixture, sentence);
        let plan: unknown = null;
        let planError: string | null = null;
        let planMs: number | null = null;
        if (parsed.forms) {
          const t0 = performance.now();
          try {
            plan = await e.plan(fixture, parsed.forms);
          } catch (err) {
            planError = String(err);
          }
          planMs = performance.now() - t0;
        }
        return { ...parsed, plan, planError, planMs };
      }, { fixture: row.fixture, sentence: row.sentence });
      const r = await run.catch((err: unknown) => {
        if (!REFERENCE) throw err;
        failed.push({ id: row.id, error: String(err) });
        console.log(`${row.id} FAILED ${String(err)}`);
        return null;
      });
      if (!r) continue;
      const m = row.mac;
      const macHasResponse = row.macResponse !== null;
      results.push({
        id: row.id,
        lang: row.lang,
        run: row.run,
        identical: r.raw === m.raw,
        raw: r.raw,
        mac_raw: m.raw,
        prompt_tokens: r.promptTokens,
        mac_prompt_tokens: m.prompt_tokens,
        cached_tokens: r.cachedTokens,
        output_tokens: r.outputTokens,
        mac_output_tokens: m.output_tokens,
        finish_reason: r.finishReason,
        ms: r.ms,
        s: r.ms / 1000,
        plan_s: r.planMs === null ? null : r.planMs / 1000,
        mac_s: m.total_s,
        thinking: /<think>|<\/think>/.test(r.raw),
        plan_matches_mac: r.planError ? false : JSON.stringify(r.plan) === JSON.stringify(row.macResponse),
        has_forms: !!r.forms,
        mac_has_response: macHasResponse,
        plan_same: r.forms && macHasResponse ? !r.planError && isDeepStrictEqual(r.plan, row.macResponse) : null,
        plan_error: r.planError,
        response: r.plan,
      });
      console.log(`${row.id} ${r.raw === m.raw ? "same" : "DIFF"} ${(r.ms / 1000).toFixed(1)}s prompt=${r.promptTokens}/${m.prompt_tokens}`);
    }

    const same = results.filter((x) => x.identical);
    const report = {
      when: new Date().toISOString(),
      base: BASE,
      reference: REFERENCE ?? null,
      load_s: load.ms / 1000,
      load_first: load,
      load_cached: loadCached,
      conditions,
      timing: timing(results),
      comparison: { ...counts(results), by_lang: countsBy(results, (x) => x.lang), by_run: countsBy(results, (x) => x.run) },
      failed,
      info: load.info,
      device_log: load.deviceLog,
      crossOriginIsolated: await page.evaluate(() => self.crossOriginIsolated),
      identical: same.length,
      total: results.length,
      prompt_tokens_equal: results.filter((x) => x.prompt_tokens === x.mac_prompt_tokens).length,
      mean_s: results.reduce((a, x) => a + x.s, 0) / results.length,
      mean_mac_s: results.reduce((a, x) => a + (x.mac_s ?? 0), 0) / results.length,
      thinking_blocks: results.filter((x) => x.thinking).length,
      plan_matches_mac_when_identical: same.filter((x) => x.plan_matches_mac).length,
      foreign_requests: foreign,
      differing: results
        .filter((x) => !x.identical)
        .map(({ id, raw, mac_raw, plan_same }) => ({ id, raw, mac_raw, plan_same })),
      rows: results,
    };
    mkdirSync(dirname(REPORT), { recursive: true });
    writeFileSync(REPORT, JSON.stringify(report, null, 1));
    console.log(JSON.stringify({ ...report, rows: undefined }, null, 1));

    expect(foreign).toEqual([]);
    expect(report.thinking_blocks).toBe(0);
    if (REFERENCE) {
      expect(failed).toEqual([]);
      expect(results.length).toBe(rows.length);
      return;
    }
    expect(report.prompt_tokens_equal).toBe(results.length);
    expect(report.plan_matches_mac_when_identical).toBe(same.length);
    expect(same.length / results.length).toBeGreaterThanOrEqual(0.85);
  });
});
