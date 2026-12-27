/**
 * The whole free-text feature in Model mode on a 7-day roster: the panel, the model, the planner,
 * the card, Yes / No, and the store. Off by default:
 *
 *   FREE_TEXT_BROWSER_CHECK=1 npx playwright test free-text-chat --project=chromium
 *   (pnpm --filter @tumbleweed/core test:free-text-browser runs it with the engine check)
 *
 * Needs the dev server with the model configured (packages/core/.env.local). FREE_TEXT_BASE_URL
 * overrides the app URL (default http://localhost:5273); FREE_TEXT_WEBGPU=1 gives headless Chromium
 * the Mac's GPU, as in free-text-engine.spec.ts.
 *
 * The roster starts on a Saturday (2026-12-05), so the roster's day order is not the calendar
 * week's: day index 0 is Saturday, 1 Sunday ... 6 Friday. Three shifts a day: 06:00 morning, 14:00
 * afternoon, 22:00 night (an evening start that belongs to the day it starts on). Hour ids are
 * d<day index>-h<shift index>.
 *
 * Two kinds of checks per command:
 * - card vs store (hard): every cell or availability mark the store changed after Yes is turned
 *   back into card rows here, independently of the app (hour id -> day by the start date, time ->
 *   shift word), and must equal the rows the card showed. A mismatch is a mapping bug.
 * - intent (soft): the change is the one the command asked for. A miss here is the model reading
 *   the command differently; it is recorded with the card text, not hidden.
 * Writes test-results/free-text-chat-report.json.
 */
import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { installInitScript, seedShiftState } from "./helpers";
import { MODEL_CONSENT_KEY } from "../../src/chat/model/modelCache";
import { LOCAL_STORAGE_KEY, ROSTER_FALLBACK_AT_KEY, parseStoredShiftState } from "../../src/lib/localStorageUtils";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.FREE_TEXT_BASE_URL ?? "http://localhost:5273";

const START_DATE = "2026-12-05"; // a Saturday
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const SHIFTS = [
  { time: "06:00", label: "morning" },
  { time: "14:00", label: "afternoon" },
  { time: "22:00", label: "night" },
];
const POSTS = [
  { id: "post-gate", value: "Gate" },
  { id: "post-kitchen", value: "Kitchen" },
  { id: "post-store", value: "מחסן" },
];
const PEOPLE = [
  { id: "w-daniel", name: "Daniel Levi" }, // A
  { id: "w-maya", name: "Maya Cohen" }, // B
  { id: "w-noa", name: "נועה כהן" }, // C (Hebrew)
  { id: "w-omer", name: "Omer Barak" }, // D
  { id: "w-tal", name: "Tal Friedman" },
];
const [A, B, C, D, E] = PEOPLE;
const [GATE, KITCHEN, STORE] = POSTS;

/** Day index of a weekday name on this roster. */
const dayIdx = (weekday: string) => {
  const start = new Date(START_DATE + "T00:00:00").getDay();
  return (WEEKDAYS.indexOf(weekday) - start + 7) % 7;
};
const hourId = (weekday: string, shift: "morning" | "afternoon" | "night") =>
  `d${dayIdx(weekday)}-h${SHIFTS.findIndex((s) => s.label === shift)}`;

function seedState() {
  if (new Date(START_DATE + "T00:00:00").getDay() !== 6) throw new Error("START_DATE must be a Saturday");
  const state = JSON.parse(readFileSync(join(HERE, "fixtures", "weekly-view-7d-with-assignments.json"), "utf8"));
  const roster = state.rosters[0];
  const hours = [];
  for (let d = 0; d < 7; d++) for (let s = 0; s < SHIFTS.length; s++) hours.push({ id: `d${d}-h${s}`, value: `${d}·${SHIFTS[s].time}` });
  Object.assign(roster, {
    posts: POSTS,
    hours,
    assignments: POSTS.map(() => hours.map(() => null)),
    manuallyEditedSlots: {},
    customCellDisplayNames: {},
    scheduleMode: "7d",
    startTime: "06:00",
    endTime: "06:00",
    startDate: START_DATE,
    cachedWeeklyState: null,
  });
  const constraints = () => POSTS.map((p) => hours.map((h) => ({ postID: p.id, hourID: h.id, availability: true })));
  state.userShiftData = PEOPLE.map((u) => ({
    user: { ...u },
    constraints: constraints(),
    constraintsByRoster: { [roster.id]: constraints() },
    totalAssignments: 0,
  }));
  state.selectedShiftCount = SHIFTS.length;
  delete state.optimizationSignature;
  return state;
}

// ------------------------------------------------------------------ store reading

interface Snapshot {
  hours: { id: string; value: string }[];
  posts: { id: string; value: string }[];
  /** post id -> hour id -> user id */
  cells: Record<string, Record<string, string | null>>;
  /** user id -> "post|hour" of closed cells */
  closed: Record<string, string[]>;
}

async function snapshot(page: Page): Promise<Snapshot> {
  // The app stores the roster in IndexedDB (src/lib/rosterStore.ts), compact (persistedStateCodec);
  // localStorage is only the legacy/fallback location. Mirror the app's load order in the page,
  // then expand the string here.
  const raw = await page.evaluate(
    ({ key, fallbackKey }) =>
      new Promise<string>((resolve) => {
        const legacy = () => localStorage.getItem(key) ?? "null";
        if (typeof indexedDB === "undefined") return resolve(legacy());
        const open = indexedDB.open("tumbleweed", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("kv");
        open.onerror = () => resolve(legacy());
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction("kv", "readonly").objectStore("kv").get(key);
          get.onerror = () => (db.close(), resolve(legacy()));
          get.onsuccess = () => {
            db.close();
            const rec = get.result as { data: string; savedAt: number } | undefined;
            const fallbackAt = Number(localStorage.getItem(fallbackKey));
            if (!rec || (localStorage.getItem(key) !== null && fallbackAt > rec.savedAt)) resolve(legacy());
            else resolve(rec.data);
          };
        };
      }),
    { key: LOCAL_STORAGE_KEY, fallbackKey: ROSTER_FALLBACK_AT_KEY }
  );
  const s = parseStoredShiftState<any>(raw);
  const roster = s.rosters.find((r: any) => r.id === s.activeRosterId) ?? s.rosters[0];
  const cells: Record<string, Record<string, string | null>> = {};
  roster.posts.forEach((p: any, pi: number) => {
    cells[p.id] = {};
    roster.hours.forEach((h: any, hi: number) => (cells[p.id][h.id] = roster.assignments[pi]?.[hi] ?? null));
  });
  const closed: Record<string, string[]> = {};
  for (const u of s.userShiftData) {
    const grid = u.constraintsByRoster?.[roster.id] ?? u.constraints;
    closed[u.user.id] = grid.flat().filter((c: any) => c.availability === false).map((c: any) => `${c.postID}|${c.hourID}`).sort();
  }
  return { hours: roster.hours, posts: roster.posts, cells, closed };
}

const personName = (id: string | null) => PEOPLE.find((p) => p.id === id)?.name ?? String(id);
const postName = (id: string) => POSTS.find((p) => p.id === id)?.value ?? id;

/** day index and time of an hour id, from the store's own hour value ("<day index>·HH:MM"). */
function slotOf(snap: Snapshot, hour: string) {
  const v = snap.hours.find((h) => h.id === hour)!.value;
  const [d, time] = v.split("·");
  const date = new Date(START_DATE + "T00:00:00");
  date.setDate(date.getDate() + parseInt(d, 10));
  return { dayIndex: parseInt(d, 10), weekday: WEEKDAYS[date.getDay()], time };
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);
const listText = (items: string[]) => (items.length <= 1 ? items[0] ?? "" : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The card's when-text for a set of hours, derived here from the hour ids (the app's rules: roster day order, ranges of 3+ days, all shifts). */
function whenOf(snap: Snapshot, hours: string[]): string {
  const byDay = new Map<number, { weekday: string; times: Set<string> }>();
  for (const h of hours) {
    const s = slotOf(snap, h);
    if (!byDay.has(s.dayIndex)) byDay.set(s.dayIndex, { weekday: s.weekday, times: new Set() });
    byDay.get(s.dayIndex)!.times.add(s.time);
  }
  const groups = new Map<string, number[]>();
  for (const d of [...byDay.keys()].sort((a, b) => a - b)) {
    const sig = [...byDay.get(d)!.times].sort().join(",");
    groups.set(sig, [...(groups.get(sig) ?? []), d]);
  }
  return [...groups.entries()]
    .map(([sig, days]) => {
      const times = sig.split(",");
      const all = times.length === SHIFTS.length;
      if (all && days.length === 7) return "the whole week";
      const runs: number[][] = [];
      for (const d of days) {
        const last = runs[runs.length - 1];
        if (last && d === last[last.length - 1] + 1) last.push(d);
        else runs.push([d]);
      }
      const name = (d: number) => capital(byDay.get(d)!.weekday);
      const daysText = listText(runs.flatMap((r) => (r.length >= 3 ? [`${name(r[0])} to ${name(r[r.length - 1])}`] : r.map(name))));
      if (all) return `${daysText} (all shifts)`;
      const shiftsText = listText(SHIFTS.filter((s) => times.includes(s.time)).map((s) => s.label));
      return days.length === 1 ? `${daysText} ${shiftsText}` : `${daysText}, ${shiftsText}`;
    })
    .join("; ");
}

interface Diff {
  cells: { post: string; hour: string; before: string | null; after: string | null }[];
  closedNow: Record<string, string[]>;
  openedNow: Record<string, string[]>;
}

function diff(a: Snapshot, b: Snapshot): Diff {
  const cells: Diff["cells"] = [];
  for (const post of Object.keys(b.cells))
    for (const hour of Object.keys(b.cells[post]))
      if ((a.cells[post]?.[hour] ?? null) !== b.cells[post][hour]) cells.push({ post, hour, before: a.cells[post]?.[hour] ?? null, after: b.cells[post][hour] });
  const closedNow: Record<string, string[]> = {};
  const openedNow: Record<string, string[]> = {};
  for (const u of Object.keys(b.closed)) {
    const was = new Set(a.closed[u] ?? []);
    const is = new Set(b.closed[u]);
    const c = [...is].filter((x) => !was.has(x));
    const o = [...was].filter((x) => !is.has(x));
    if (c.length) closedNow[u] = c;
    if (o.length) openedNow[u] = o;
  }
  return { cells, closedNow, openedNow };
}

/** The card rows the written changes stand for, built from the store diff alone. */
function rowsFromDiff(snap: Snapshot, d: Diff): string[] {
  const groups = new Map<string, { text: (when: string) => string; hours: string[] }>();
  for (const c of d.cells) {
    const k = `${c.before}|${c.after}|${c.post}`;
    const post = postName(c.post);
    const text = c.after
      ? c.before
        ? (w: string) => `${personName(c.after)} replaces ${personName(c.before)} on ${post}: ${w}`
        : (w: string) => `Put ${personName(c.after)} on ${post}: ${w}`
      : (w: string) => `Take ${personName(c.before)} off ${post}: ${w}`;
    if (!groups.has(k)) groups.set(k, { text, hours: [] });
    groups.get(k)!.hours.push(c.hour);
  }
  for (const [user, cells] of Object.entries(d.closedNow)) {
    // a slot closed on every post is "can't work"; anything else is reported raw
    const bySlot = new Map<string, Set<string>>();
    for (const x of cells) {
      const [post, hour] = x.split("|");
      bySlot.set(hour, new Set([...(bySlot.get(hour) ?? []), post]));
    }
    const every = [...bySlot.entries()].filter(([, posts]) => posts.size === POSTS.length).map(([h]) => h);
    if (every.length) groups.set(`close|${user}`, { text: (w) => `${personName(user)} can't work: ${w}`, hours: every });
    const partial = [...bySlot.entries()].filter(([, posts]) => posts.size !== POSTS.length);
    if (partial.length) groups.set(`close-part|${user}`, { text: () => `(partial availability change ${JSON.stringify(partial.map(([h, p]) => [h, [...p]]))})`, hours: [] });
  }
  return [...groups.values()].map((g) => g.text(whenOf(snap, g.hours))).sort();
}

// ------------------------------------------------------------------ panel driving

/** The message list's text (the panel minus its header, status line and input row). */
async function panelText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const input = document.querySelector('[data-testid="chat-input"]');
    const el = input?.closest("form")?.previousElementSibling as HTMLElement | null | undefined;
    return el?.innerText ?? "";
  });
}

/** Sends a command and returns the new reply (text, card rows) and the seconds to the reply. */
async function send(page: Page, command: string) {
  const before = await panelText(page);
  const cardsBefore = await page.getByTestId("chat-card").count();
  await page.getByTestId("chat-input").fill(command);
  const t0 = Date.now();
  await page.getByTestId("chat-send").click();
  // done: not reading any more, and something follows the command's own line
  await page.waitForFunction(
    ({ beforeLen, command }) => {
      if (document.querySelector('[data-testid="chat-reading"]')) return false;
      const input = document.querySelector('[data-testid="chat-input"]');
      const text = ((input?.closest("form")?.previousElementSibling as HTMLElement | null)?.innerText ?? "");
      const i = text.lastIndexOf(command);
      return text.length > beforeLen && i >= 0 && text.slice(i + command.length).trim().length > 0;
    },
    { beforeLen: before.length, command },
    { timeout: 120_000, polling: 50 },
  );
  const s = (Date.now() - t0) / 1000;
  const after = await panelText(page);
  const reply = after.slice(after.lastIndexOf(command) + command.length).trim();
  const cards = page.getByTestId("chat-card");
  const hasCard = (await cards.count()) > cardsBefore;
  const rows = hasCard ? (await cards.last().locator("li > div:first-child").allInnerTexts()).map((t) => t.trim()) : [];
  return { reply, card: hasCard ? cards.last() : null, rows, s };
}

async function decide(page: Page, card: ReturnType<Page["getByTestId"]>, yes: boolean) {
  await card.getByTestId(yes ? "chat-yes" : "chat-no").click();
  await expect(card.getByTestId("chat-yes")).toBeDisabled({ timeout: 10_000 });
}

/** Waits until the persisted store differs from `before` (or `ms` pass), then reads it. */
async function storeAfter(page: Page, before: Snapshot, ms = 5000): Promise<Snapshot> {
  const t0 = Date.now();
  for (;;) {
    const s = await snapshot(page);
    if (JSON.stringify(s) !== JSON.stringify(before) || Date.now() - t0 > ms) return s;
    await page.waitForTimeout(100);
  }
}

// ------------------------------------------------------------------ the check

if (process.env.FREE_TEXT_WEBGPU) {
  test.use({
    channel: "chromium",
    launchOptions: { args: ["--enable-unsafe-webgpu", "--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] },
  });
}

test.describe("free-text chat in Model mode on a 7-day roster", () => {
  test.skip(!process.env.FREE_TEXT_BROWSER_CHECK, "set FREE_TEXT_BROWSER_CHECK=1 (needs the model)");

  test("commands map to the right cells both ways", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "chromium only");
    test.setTimeout(30 * 60 * 1000);
    // the Vite HMR socket never reaches the server: edits elsewhere do not reload the page mid-run
    await page.routeWebSocket(/./, () => undefined);
    await installInitScript(page);
    await page.addInitScript((key) => localStorage.setItem(key, "yes"), MODEL_CONSENT_KEY);
    await seedShiftState(page, seedState());
    await page.goto(`${BASE}/app/`);
    await expect(page.getByRole("main")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Weekly", exact: true }).click();
    await expect(page.getByTestId("weekly-roster-grid")).toBeVisible();

    const seeded = await snapshot(page);
    expect(seeded.hours.map((h) => h.value)).toEqual(seedState().rosters[0].hours.map((h: any) => h.value));

    await page.getByTestId("chat-open").click();
    await page.getByTestId("chat-mode-model").click();
    expect(await page.evaluate(() => localStorage.getItem("chat.readingMode"))).toBe("model");
    await page.getByTestId("chat-input").click(); // the model is loaded once the assistant is used
    await expect(page.getByTestId("chat-model-status")).toContainText("Model ready", { timeout: 10 * 60 * 1000 });
    const modelStatus = await page.getByTestId("chat-model-status").innerText();

    const report: any[] = [];
    const step = async (
      name: string,
      command: string,
      opts: { yes?: boolean; intent?: (before: Snapshot, after: Snapshot, d: Diff, reply: string) => string | null },
    ) => {
      const before = await snapshot(page);
      const r = await send(page, command);
      const entry: any = { step: name, command, s: r.s, reply: r.reply, card_rows: r.rows };
      let after = before;
      if (r.card && opts.yes !== undefined) {
        await decide(page, r.card, opts.yes);
        after = opts.yes ? await storeAfter(page, before) : await storeAfter(page, before, 1500);
      }
      const d = diff(before, after);
      entry.written = d.cells.map((c) => ({ ...c, slot: slotOf(after, c.hour), post_name: postName(c.post) }));
      entry.closed = d.closedNow;
      entry.opened = d.openedNow;
      if (r.card && opts.yes) {
        entry.rows_from_store = rowsFromDiff(after, d);
        entry.card_matches_store = JSON.stringify(entry.rows_from_store) === JSON.stringify([...r.rows].sort());
      }
      entry.misread = opts.intent ? opts.intent(before, after, d, r.reply) : null;
      report.push(entry);
      console.log(`${name}: ${r.s.toFixed(1)}s | ${r.rows.join(" / ") || r.reply.replace(/\n/g, " / ")}${entry.misread ? ` | MISREAD: ${entry.misread}` : ""}${entry.card_matches_store === false ? " | CARD != STORE" : ""}`);
      // hard: whatever the card said is exactly what was written
      if (r.card && opts.yes) expect.soft(entry.rows_from_store, `${name}: card rows vs written cells`).toEqual([...r.rows].sort());
      if (r.card && opts.yes === false) expect.soft(d, `${name}: No writes nothing`).toEqual({ cells: [], closedNow: {}, openedNow: {} });
      // soft: the model read the command as meant
      expect.soft(entry.misread, `${name}: ${command}`).toBeNull();
      return entry;
    };

    /** Exactly these cells changed, to these people. */
    const exactly = (want: { post: string; hour: string; person: string | null }[]) => (_b: Snapshot, _a: Snapshot, d: Diff) => {
      const got = d.cells.map((c) => `${c.post}|${c.hour}|${c.after}`).sort();
      const exp = want.map((w) => `${w.post}|${w.hour}|${w.person}`).sort();
      const extra = Object.keys(d.closedNow).length + Object.keys(d.openedNow).length;
      return JSON.stringify(got) === JSON.stringify(exp) && !extra ? null : `wrote ${JSON.stringify(got)}, wanted ${JSON.stringify(exp)}${extra ? " (and availability changed)" : ""}`;
    };

    await step("1 put A", `put ${A.name.split(" ")[0]} on the ${GATE.value} sunday morning`, {
      yes: true,
      intent: exactly([{ post: GATE.id, hour: hourId("sunday", "morning"), person: A.id }]),
    });
    await step("2 B nights", `${B.name.split(" ")[0]} on ${KITCHEN.value} monday to wednesday nights`, {
      yes: true,
      intent: exactly(["monday", "tuesday", "wednesday"].map((d) => ({ post: KITCHEN.id, hour: hourId(d, "night"), person: B.id }))),
    });
    await step("3 Hebrew", `תשים את ${C.name.split(" ")[0]} ב${STORE.value} ביום שישי בבוקר`, {
      yes: true,
      intent: exactly([{ post: STORE.id, hour: hourId("friday", "morning"), person: C.id }]),
    });
    await step("4 A can't work friday", `${A.name.split(" ")[0]} can't work friday`, {
      yes: true,
      intent: (_b, _a, d) => {
        const want = POSTS.flatMap((p) => SHIFTS.map((_, s) => `${p.id}|d${dayIdx("friday")}-h${s}`)).sort();
        const got = (d.closedNow[A.id] ?? []).sort();
        const others = Object.keys(d.closedNow).filter((u) => u !== A.id).length + Object.keys(d.openedNow).length + d.cells.length;
        return JSON.stringify(got) === JSON.stringify(want) && !others ? null : `closed ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}; other changes ${others}`;
      },
    });
    await step("5 take A off", `take ${A.name.split(" ")[0]} off the ${GATE.value} sunday morning`, {
      yes: true,
      intent: exactly([{ post: GATE.id, hour: hourId("sunday", "morning"), person: null }]),
    });
    await step("6 query", `who is on ${KITCHEN.value} tuesday night?`, {
      intent: (_b, _a, d, reply) =>
        reply.includes(B.name) || reply.includes(B.name.split(" ")[0]) ? (d.cells.length ? "the query changed the roster" : null) : `answer does not name ${B.name}: ${reply}`,
    });
    await step("7 hand-over", `${B.name.split(" ")[0]} off ${KITCHEN.value} monday night, put ${D.name.split(" ")[0]}`, {
      yes: true,
      intent: exactly([{ post: KITCHEN.id, hour: hourId("monday", "night"), person: D.id }]),
    });
    await step("8 No", `put ${E.name.split(" ")[0]} on the ${GATE.value} saturday afternoon`, {
      yes: false,
      intent: (_b, _a, d) => (d.cells.length ? "No wrote cells" : null),
    });

    // the grid shows the same as the store for the cells the run touched
    const final = await snapshot(page);
    const badges: any[] = [];
    for (const [post, hour] of [
      [KITCHEN.id, hourId("monday", "night")],
      [KITCHEN.id, hourId("tuesday", "night")],
      [STORE.id, hourId("friday", "morning")],
      [GATE.id, hourId("sunday", "morning")],
    ]) {
      const pi = final.posts.findIndex((p) => p.id === post);
      const hi = final.hours.findIndex((h) => h.id === hour);
      badges.push({ post, hour, store: personName(final.cells[post][hour]), grid: (await page.getByTestId(`cell-${pi}-${hi}`).innerText()).trim() });
    }

    const out = { when: new Date().toISOString(), base: BASE, model_status: modelStatus, start_date: START_DATE, steps: report, grid_badges: badges };
    mkdirSync(join(HERE, "..", "..", "test-results"), { recursive: true });
    writeFileSync(join(HERE, "..", "..", "test-results", "free-text-chat-report.json"), JSON.stringify(out, null, 1));
    console.log(JSON.stringify({ model_status: modelStatus, mean_s: report.reduce((a, x) => a + x.s, 0) / report.length, grid_badges: badges }, null, 1));
  });
});
