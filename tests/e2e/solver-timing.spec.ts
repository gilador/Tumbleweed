/**
 * How long the roster solver takes in the browser, across roster sizes. Off by default:
 *
 *   E2E_PORT=5333 SOLVER_TIMING=1 npx playwright test solver-timing --project=chromium --workers=1
 *
 * SOLVER_TIMING_SIZES (comma-separated names) limits the run; SOLVER_TIMING_REPORT is the report's path,
 * rewritten after every size. Per size: `autoAssignRoster` called 5 times in the app's page (the first
 * call starts the solver worker and loads HiGHS), then the "Find a schedule" button once after a reload.
 * This measures: it asserts only that every size has a record. The free-text model is blocked, so that
 * loading it does not compete with the solver.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "fs";
import { cpus, loadavg } from "os";
import { dirname } from "path";
import { LOCAL_STORAGE_KEY, serializeShiftStateForStorage } from "../../src/lib/localStorageUtils";
import { staffShortfall, requiredStaff } from "../../src/service/shiftLevels";
import type { PersistedShiftData } from "../../src/stores/shiftStore";
import { seedState, type TestFixture } from "./freeTextRoster";

const REPORT = process.env.SOLVER_TIMING_REPORT ?? "test-results/solver-timing-report.json";
const ONLY = process.env.SOLVER_TIMING_SIZES?.split(",").map((s) => s.trim());
const CAP_MS = 5 * 60 * 1000;
const CALLS = 5;
const START_DATE = "2026-12-27";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const SHIFTS: Record<number, string[]> = {
  2: ["06:00", "18:00"],
  3: ["06:00", "14:00", "22:00"],
  4: ["06:00", "12:00", "18:00", "00:00"],
};

interface Size {
  name: string;
  mode: "24h" | "7d";
  people: number;
  posts: number;
  shiftsPerDay: number;
  availability: "all" | "20pct-unavailable";
}

function size(mode: Size["mode"], people: number, posts: number, shiftsPerDay: number, availability: Size["availability"]): Size {
  const name = `${mode}-${people}x${posts}-${shiftsPerDay}s-${availability === "all" ? "all" : "u20"}`;
  return { name, mode, people, posts, shiftsPerDay, availability };
}

const GRID: Size[] = [
  ...([[9, 3], [15, 5], [30, 8], [60, 12], [104, 20]] as const).flatMap(([people, posts]) =>
    (["24h", "7d"] as const).flatMap((mode) => (["all", "20pct-unavailable"] as const).map((a) => size(mode, people, posts, 3, a))),
  ),
  ...[2, 4].flatMap((shifts) => (["24h", "7d"] as const).map((mode) => size(mode, 30, 8, shifts, "all"))),
];

/** mulberry32 */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ (t >>> 14);
    return ((t >>> 0) / 4294967296);
  };
}

/** Unavailability is drawn per (person, day, shift) and closes every post there. */
function fixtureOf(s: Size): TestFixture {
  const people = Array.from({ length: s.people }, (_, i) => ({ id: `p${i + 1}`, name: `Person ${i + 1}` }));
  const posts = Array.from({ length: s.posts }, (_, i) => ({ id: `s${i + 1}`, name: `Post ${i + 1}` }));
  const starts = SHIFTS[s.shiftsPerDay];
  const days = s.mode === "7d" ? WEEKDAYS : [""];
  const next = random(20261224);
  const unavailable =
    s.availability === "all"
      ? []
      : people.flatMap((person) =>
          days.flatMap((day) =>
            starts.flatMap((shift) => (next() < 0.2 ? posts.map((post) => ({ person: person.id, post: post.id, day, shift })) : [])),
          ),
        );
  return {
    mode: s.mode,
    start_date: s.mode === "7d" ? START_DATE : null,
    today: START_DATE,
    open: starts[0],
    close: starts[0],
    shifts: starts.map((start) => ({ label: start, start })),
    people,
    posts,
    assignments: [],
    unavailable,
  };
}

interface SolverMessage {
  withOptions: boolean;
  shifts: number;
}

type TimingWindow = Window & {
  __solverPosts: SolverMessage[];
  __click?: { toast_s: number; text: string; failed: boolean };
};

type Cells = (string | null)[][];

interface Check {
  filled: number;
  cells: number;
  unavailableAssigned: number;
  twoPostsAtOnce: number;
  neighbouringShifts: number;
}

/** The roster's own rules, counted on what was written: person ids per post and flat shift. */
function checkCells(assignments: Cells, state: PersistedShiftData): Check {
  const grids = new Map(state.userShiftData.map((u) => [u.user.id, u.constraints]));
  const check: Check = { filled: 0, cells: 0, unavailableAssigned: 0, twoPostsAtOnce: 0, neighbouringShifts: 0 };
  let previous = new Set<string>();
  for (let h = 0; h < (assignments[0]?.length ?? 0); h++) {
    const now = new Set<string>();
    assignments.forEach((row, p) => {
      check.cells++;
      const who = row[h];
      if (!who) return;
      check.filled++;
      if (!grids.get(who)?.[p]?.[h]?.availability) check.unavailableAssigned++;
      if (now.has(who)) check.twoPostsAtOnce++;
      else if (previous.has(who)) check.neighbouringShifts++;
      now.add(who);
    });
    previous = now;
  }
  return check;
}

async function seedStorage(page: Page, appUrl: string, state: PersistedShiftData) {
  const blank = `${appUrl}__solver-timing-blank`;
  await page.route(blank, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(blank);
  await page.evaluate(
    ({ key, saved }) => {
      localStorage.clear();
      localStorage.setItem("tumbleweed-lang", "en");
      localStorage.setItem("tumbleweed-drive-connect-dismissed", "true");
      localStorage.setItem(key, saved);
    },
    { key: LOCAL_STORAGE_KEY, saved: serializeShiftStateForStorage(state) },
  );
}

/** The saved roster as the app would load it. Runs the app's own modules in the page. */
async function readStore(page: Page): Promise<PersistedShiftData> {
  return page.evaluate(async () => {
    const store: typeof import("../../src/lib/rosterStore") = await import(/* @vite-ignore */ "/app/src/lib/rosterStore.ts" as string);
    const utils: typeof import("../../src/lib/localStorageUtils") = await import(/* @vite-ignore */ "/app/src/lib/localStorageUtils.ts" as string);
    const record = (await store.rosterStoreGet(utils.LOCAL_STORAGE_KEY)) as { data: string } | undefined;
    const raw = record?.data ?? localStorage.getItem(utils.LOCAL_STORAGE_KEY);
    return utils.parseStoredShiftState<PersistedShiftData>(raw ?? "null");
  });
}

async function openApp(page: Page, appUrl: string) {
  await page.goto(appUrl);
  await expect(page.locator("#optimize-button:visible")).toBeVisible({ timeout: 120_000 });
  await page.waitForTimeout(3000);
}

interface Call {
  ms: number;
  ok: boolean;
  failure?: string;
  filled?: number;
  workerSolves: number;
  wholeRosterSolves: number;
  mainThreadFallback: boolean;
  check?: Check;
}

async function callSolver(page: Page, state: PersistedShiftData, warnings: string[]): Promise<Call> {
  const before = warnings.length;
  const run = await page.evaluate(
    async ({ state, cap }) => {
      const app: typeof import("../../src/service/autoAssign") = await import(/* @vite-ignore */ "/app/src/service/autoAssign.ts" as string);
      const w = window as unknown as TimingWindow;
      w.__solverPosts = [];
      let timer = 0;
      const timeout = new Promise<null>((done) => (timer = window.setTimeout(() => done(null), cap)));
      const t0 = performance.now();
      const result = await Promise.race([app.autoAssignRoster({ ...state, syncStatus: "idle" }, state.activeRosterId), timeout]);
      const ms = performance.now() - t0;
      clearTimeout(timer);
      return { ms, result, posts: w.__solverPosts };
    },
    { state, cap: CAP_MS },
  );
  const call: Call = {
    ms: Math.round(run.ms * 10) / 10,
    ok: run.result?.ok === true,
    workerSolves: run.posts.length,
    wholeRosterSolves: run.posts.filter((p) => !p.withOptions).length,
    mainThreadFallback: warnings.slice(before).some((w) => /main thread/.test(w)),
  };
  if (!run.result) call.failure = `did not finish in ${CAP_MS / 1000} s`;
  else if (run.result.ok === false) call.failure = run.result.reason;
  else {
    call.check = checkCells(run.result.assignments, state);
    call.filled = call.check.filled;
  }
  return call;
}

interface UserRun {
  toast_s: number | null;
  stored_s: number | null;
  toastFigure: string | null;
  ok: boolean;
  failure?: string;
  workerSolves: number;
  check?: Check;
}

async function pressButton(page: Page): Promise<UserRun> {
  const button = page.locator("#optimize-button:visible");
  await page.evaluate(() => {
    const w = window as unknown as TimingWindow;
    w.__solverPosts = [];
    delete w.__click;
    let t0 = 0;
    document.addEventListener("click", () => (t0 = performance.now()), { capture: true, once: true });
    const observer = new MutationObserver(() => {
      if (!t0) return;
      const toasts = [...document.querySelectorAll<HTMLElement>('[data-testid="toast-stack"] [data-toast-style]')];
      const done = toasts.find((t) => t.getAttribute("role") === "alert" || /optimized successfully/.test(t.textContent ?? ""));
      if (!done) return;
      observer.disconnect();
      const text = done.textContent ?? "";
      const failed = done.getAttribute("role") === "alert";
      // two frames: the written roster is painted, not only in the DOM
      requestAnimationFrame(() => requestAnimationFrame(() => (w.__click = { toast_s: (performance.now() - t0) / 1000, text, failed })));
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const t0 = Date.now();
  await button.click();
  const solves = () => page.evaluate(() => (window as unknown as TimingWindow).__solverPosts.length);
  try {
    await page.waitForFunction(() => !!(window as unknown as TimingWindow).__click, undefined, { timeout: CAP_MS, polling: 100 });
  } catch {
    return { toast_s: null, stored_s: null, toastFigure: null, ok: false, failure: `did not finish in ${CAP_MS / 1000} s`, workerSolves: await solves() };
  }
  const click = await page.evaluate(() => (window as unknown as TimingWindow).__click!);
  const run: UserRun = {
    toast_s: Math.round(click.toast_s * 1000) / 1000,
    stored_s: null,
    toastFigure: /\((\d[^)]*)\)/.exec(click.text)?.[1] ?? null,
    ok: !click.failed,
    workerSolves: await solves(),
  };
  if (click.failed) {
    run.failure = click.text;
    return run;
  }
  for (;;) {
    const state = await readStore(page);
    const assignments = state.rosters[0].assignments;
    if (assignments.some((row) => row.some(Boolean))) {
      run.stored_s = (Date.now() - t0) / 1000;
      run.check = checkCells(assignments, state);
      return run;
    }
    if (Date.now() - t0 > CAP_MS) return run;
    await page.waitForTimeout(100);
  }
}

async function measure(browser: Browser, baseURL: string, s: Size) {
  const fixture = fixtureOf(s);
  const { state: seeded, heldShifts } = seedState(fixture);
  const hours = seeded.rosters[0].hours.length;
  const info = {
    name: s.name,
    mode: s.mode,
    people: s.people,
    posts: s.posts,
    shiftsPerDay: s.shiftsPerDay,
    days: s.mode === "7d" ? 7 : 1,
    cells: s.posts * hours,
    availability: s.availability,
    requiredStaff: requiredStaff(s.posts, hours),
    shortfall: staffShortfall(s.posts, s.people, hours),
    heldShifts,
  };
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  try {
    await context.route("**/__model/**", (route) => route.abort());
    await context.addInitScript(() => {
      const w = window as unknown as TimingWindow;
      w.__solverPosts = [];
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
        const message = args[0] as { userData?: { constraints: unknown[][] }[]; options?: unknown } | null;
        if (message?.userData) w.__solverPosts.push({ withOptions: !!message.options, shifts: message.userData[0]?.constraints[0]?.length ?? 0 });
        return (post as (...a: unknown[]) => void).apply(this, args);
      };
    });
    const page = await context.newPage();
    const warnings: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text().slice(0, 300));
    });
    const appUrl = `${baseURL}/app/`;
    await seedStorage(page, appUrl, seeded);
    await openApp(page, appUrl);

    const state = await readStore(page);
    const roster = state.rosters[0];
    const closed = state.userShiftData.reduce((n, u) => n + u.constraints.flat().filter((c) => !c.availability).length, 0);
    expect(
      [state.userShiftData.length, roster.posts.length, roster.hours.length, closed, roster.assignments.flat().filter(Boolean).length],
      `${s.name}: the store holds the seeded roster`,
    ).toEqual([s.people, s.posts, hours, fixture.unavailable.length, 0]);

    const calls: Call[] = [];
    for (let i = 0; i < CALLS; i++) {
      const call = await callSolver(page, state, warnings);
      calls.push(call);
      if (call.failure?.startsWith("did not finish")) break;
    }
    const later = calls.slice(1).map((c) => c.ms).sort((a, b) => a - b);
    const mid = Math.floor(later.length / 2);
    const solver = {
      first_ms: calls[0].ms,
      median_ms: later.length ? (later.length % 2 ? later[mid] : (later[mid - 1] + later[mid]) / 2) : null,
      min_ms: later[0] ?? null,
      max_ms: later[later.length - 1] ?? null,
      ok: calls.every((c) => c.ok),
      failure: calls.find((c) => c.failure)?.failure,
      calls,
    };

    // reload: the user's first press starts with a cold solver worker
    await page.close();
    const fresh = await context.newPage();
    fresh.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text().slice(0, 300));
    });
    await seedStorage(fresh, appUrl, seeded);
    await openApp(fresh, appUrl);
    const warned = warnings.length;
    const user = await pressButton(fresh);
    return { ...info, solver, user: { ...user, mainThreadFallback: warnings.slice(warned).some((w) => /main thread/.test(w)) } };
  } finally {
    await context.close();
  }
}

test("solver timing across roster sizes", async ({ browser, browserName, baseURL }) => {
  test.skip(process.env.SOLVER_TIMING !== "1", "set SOLVER_TIMING=1 to measure");
  test.skip(browserName !== "chromium", "chromium only");
  test.setTimeout(3 * 60 * 60 * 1000);
  const sizes = GRID.filter((s) => !ONLY || ONLY.includes(s.name));
  expect(sizes.length, `no size matches ${ONLY}`).toBeGreaterThan(0);

  const probe = await browser.newPage();
  const cdp = await probe.context().newCDPSession(probe);
  const version = await cdp.send("Browser.getVersion");
  const conditions = {
    browser: version.product,
    userAgent: await probe.evaluate(() => navigator.userAgent),
    hardwareConcurrency: await probe.evaluate(() => navigator.hardwareConcurrency),
    cpu: cpus()[0]?.model,
    loadAverageAtStart: loadavg(),
    baseURL,
    server: "Vite dev server (development build of React)",
    viewport: "1440x900",
    date: new Date().toISOString(),
    capSeconds: CAP_MS / 1000,
  };
  await probe.close();

  const records: unknown[] = [];
  const broken: string[] = [];
  mkdirSync(dirname(REPORT), { recursive: true });
  for (const s of sizes) {
    try {
      const record = await measure(browser, baseURL!, s);
      records.push(record);
      if (!record.solver.ok || !record.user.ok) broken.push(s.name);
    } catch (e) {
      records.push({ name: s.name, error: String(e) });
      broken.push(s.name);
    }
    writeFileSync(REPORT, JSON.stringify({ conditions, sizes: records }, null, 2));
    console.log(JSON.stringify(records[records.length - 1], (k, v) => (k === "calls" ? undefined : v)));
  }
  expect(records).toHaveLength(sizes.length);
  expect(broken, "sizes that did not run or did not fill").toEqual([]);
});
