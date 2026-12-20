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
 */
import { test, expect } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = process.env.FREE_TEXT_MAC_RUNS ?? "/Users/gilador/tumbleweed/stage2/runs";
const BASE = process.env.FREE_TEXT_BASE_URL ?? "http://localhost:5273";
const FIXTURE = join(HERE, "..", "..", "src", "chat", "model", "__tests__", "__fixtures__", "freeTextParity.json");
const LIMIT = parseInt(process.env.FREE_TEXT_ROWS ?? "0", 10) || undefined;

interface MacOut {
  raw: string;
  prompt_tokens: number | null;
  output_tokens: number | null;
  total_s: number | null;
}

function readJsonl(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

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
    test.setTimeout(60 * 60 * 1000);
    const data = JSON.parse(readFileSync(FIXTURE, "utf8"));
    const mac = new Map<string, MacOut>();
    const macResponse = new Map<string, unknown>();
    for (const set of ["fresh2_en", "fresh2_he"]) {
      const dir = join(RUNS, `fix-dicta-v11-${set}`);
      test.skip(!existsSync(join(dir, "outputs.jsonl")), `no Mac outputs at ${dir}`);
      for (const o of readJsonl(join(dir, "outputs.jsonl"))) mac.set(o.id as string, o as unknown as MacOut);
      for (const r of readJsonl(join(dir, "results.jsonl"))) macResponse.set(r.id as string, r.response);
    }
    const rows = (data.rows as { id: string; set: string; fixture: string; waiting: unknown; sentence: string }[])
      .filter((r) => r.set.startsWith("fresh2_") && mac.has(r.id))
      .slice(0, LIMIT)
      .map((r) => {
        const fixture = structuredClone(data.fixtures[r.fixture]);
        if (r.waiting !== null) fixture.waiting_card = r.waiting;
        return { id: r.id, fixture, sentence: r.sentence };
      });
    expect(rows.length).toBeGreaterThanOrEqual(LIMIT ?? 20);

    const origin = new URL(BASE).origin;
    const foreign: string[] = [];
    page.on("request", (req) => {
      const u = req.url();
      if (!u.startsWith(origin) && !u.startsWith("blob:") && !u.startsWith("data:")) foreign.push(u);
    });

    // the Vite HMR socket is answered here and never reaches the server, so an edit elsewhere in the
    // tree does not reload the page in the middle of the run
    await page.routeWebSocket(/./, () => undefined);
    await page.goto(`${BASE}/tumbleweed/`);
    // nothing the engine does before this point: the requests that follow are the engine's
    foreign.length = 0;
    const load = await page.evaluate(async () => {
      await import(/* @vite-ignore */ "/tumbleweed/src/chat/model/engineDevHook.ts");
      const ft = (window as any).__freeText;
      if (!ft?.engine) throw new Error("no engine: is VITE_FREE_TEXT_MODEL_URL set?");
      const t0 = performance.now();
      await ft.engine.load();
      return {
        ms: performance.now() - t0,
        status: ft.engine.status(),
        info: ft.info(),
        // llama.cpp's own lines about the device and the offload, to confirm the backend
        deviceLog: (ft.log() as string[]).filter((l) => /webgpu|offload|CPU_REPACK|model buffer/i.test(l)).slice(0, 12),
      };
    });
    expect(load.status).toEqual({ phase: "ready" });

    const results: any[] = [];
    for (const row of rows) {
      const r = await page.evaluate(async ({ fixture, sentence }) => {
        const e = (window as any).__freeText.engine;
        const parsed = await e.parse(fixture, sentence);
        let plan: unknown = null;
        let planError: string | null = null;
        if (parsed.forms) {
          try {
            plan = await e.plan(fixture, parsed.forms);
          } catch (err) {
            planError = String(err);
          }
        }
        return { ...parsed, plan, planError };
      }, row);
      const m = mac.get(row.id)!;
      results.push({
        id: row.id,
        identical: r.raw === m.raw,
        raw: r.raw,
        mac_raw: m.raw,
        prompt_tokens: r.promptTokens,
        mac_prompt_tokens: m.prompt_tokens,
        cached_tokens: r.cachedTokens,
        output_tokens: r.outputTokens,
        mac_output_tokens: m.output_tokens,
        finish_reason: r.finishReason,
        s: r.ms / 1000,
        mac_s: m.total_s,
        thinking: /<think>|<\/think>/.test(r.raw),
        plan_matches_mac: r.planError ? false : JSON.stringify(r.plan) === JSON.stringify(macResponse.get(row.id) ?? null),
        plan_error: r.planError,
      });
      console.log(`${row.id} ${r.raw === m.raw ? "same" : "DIFF"} ${(r.ms / 1000).toFixed(1)}s prompt=${r.promptTokens}/${m.prompt_tokens}`);
    }

    const same = results.filter((x) => x.identical);
    const report = {
      when: new Date().toISOString(),
      base: BASE,
      load_s: load.ms / 1000,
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
      differing: results.filter((x) => !x.identical).map(({ id, raw, mac_raw }) => ({ id, raw, mac_raw })),
      rows: results,
    };
    mkdirSync(join(HERE, "..", "..", "test-results"), { recursive: true });
    writeFileSync(join(HERE, "..", "..", "test-results", "free-text-engine-report.json"), JSON.stringify(report, null, 1));
    console.log(JSON.stringify({ ...report, rows: undefined }, null, 1));

    expect(foreign).toEqual([]);
    expect(report.thinking_blocks).toBe(0);
    expect(report.prompt_tokens_equal).toBe(results.length);
    expect(report.plan_matches_mac_when_identical).toBe(same.length);
    expect(same.length / results.length).toBeGreaterThanOrEqual(0.85);
  });
});
