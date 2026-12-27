/**
 * The assistant measured end to end through the running app: for each sampled test command the app is
 * seeded with the item's roster, the sentence is typed, a scripted user answers and presses Yes, and
 * the saved roster is compared with the one the gold response should leave. Off by default:
 *
 *   FREE_TEXT_BROWSER_CHECK=1 FREE_TEXT_WEBGPU=1 FREE_TEXT_RUN_REFERENCE=<sample.json> \
 *     npx playwright test free-text-e2e --project=chromium --workers=1
 *
 * FREE_TEXT_ROWS limits the items; FREE_TEXT_E2E_IDS (comma-separated) runs those and replaces them in
 * an existing report; FREE_TEXT_E2E_RESUME=1 skips items the report already holds (harness errors run
 * again). FREE_TEXT_E2E_REPORT is the report's path: Playwright empties test-results at the start of
 * every run, so a report to resume or to keep must be somewhere else.
 *
 * The scripted user presses the button the item's continuation answer names, and always presses Yes.
 * Classes: right, wrong_change, no_action, acted_wrongly, wrong_reply, harness_error (the run, not the
 * assistant). This measures and never fails on a wrong answer: it asserts only that every item has a record.
 */
import { test as base, expect, type BrowserContext, type Page } from "@playwright/test";
import { execFileSync } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { MODEL_CONSENT_KEY } from "../../src/chat/model/modelCache";
import { LOCAL_STORAGE_KEY, ROSTER_FALLBACK_AT_KEY, parseStoredShiftState, serializeShiftStateForStorage } from "../../src/lib/localStorageUtils";
import type { Fixture, PlannerAnswer, PlannerResponse, QuestionChoice } from "../../src/chat/model/contractTypes";
import type { PersistedShiftData } from "../../src/stores/shiftStore";
import { expectedAfter, expectedDiff, seedState, viewDiff, viewOfFixture, viewOfStore, type GoldResponse, type RosterView, type RunRow, type TestFixture } from "./freeTextRoster";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.FREE_TEXT_BASE_URL ?? "http://localhost:5273";
const REFERENCE = process.env.FREE_TEXT_RUN_REFERENCE;
const REPORT = resolve(process.env.FREE_TEXT_E2E_REPORT ?? join(HERE, "..", "..", "test-results", "free-text-e2e-report.json"));
const LIMIT = parseInt(process.env.FREE_TEXT_ROWS ?? "0", 10) || undefined;
const IDS = (process.env.FREE_TEXT_E2E_IDS || undefined)?.split(",").map((s) => s.trim()).filter(Boolean);
const RESUME = !!process.env.FREE_TEXT_E2E_RESUME;
const CONTRACT = join(HERE, "..", "..", "..", "..", "scripts", "stage2", "contract");

type ItemClass = "right" | "wrong_change" | "no_action" | "acted_wrongly" | "wrong_reply" | "harness_error";
type ReplyKind = "card" | "blocked_card" | "question" | "refusal" | "answer" | "not_understood" | "error";

interface EngineCall {
  type: "parse" | "plan";
  fixture: Fixture;
  input?: string;
  raw?: string;
  ms?: number;
  answers?: PlannerAnswer[];
  response?: PlannerResponse;
  error?: string;
}

type EvalWindow = Omit<Window, "__freeText"> & {
  __e2eCalls: EngineCall[];
  __freeText?: {
    render(fixture: Fixture, command: string): string;
    info(): Record<string, unknown> | null;
    engine: {
      status(): { phase: string; message?: string };
      parse(fixture: Fixture, command: string): Promise<{ raw: string; ms: number }>;
      plan(fixture: Fixture, forms: unknown, answers?: PlannerAnswer[]): Promise<PlannerResponse>;
    } | null;
  };
};

interface Message {
  kind: "you" | "card" | "question" | "text";
  text: string;
  rows: string[];
  open: boolean;
  yes: boolean;
  buttons: string[];
}

interface Step {
  did: string;
  s: number;
  replies: Pick<Message, "kind" | "text" | "rows" | "buttons">[];
}

interface ItemRecord {
  id: string;
  set: string;
  lang: string;
  sentence: string;
  fixture: string;
  gold_kind: string;
  mac_correct: boolean;
  mac_e2e_correct: boolean | null;
  class: ItemClass;
  sub?: string;
  why?: string;
  check?: "exact" | "loose";
  compared?: string;
  [detail: string]: unknown;
}

// ------------------------------------------------------------------ the app's page

/** An empty page of the app's origin: storage is set before the app reads it, and the cached model stays. */
async function seedStorage(page: Page, state: PersistedShiftData, lang: string) {
  const blank = `${BASE}/__free-text-e2e-blank`;
  await page.route(blank, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
  await page.goto(blank);
  await page.evaluate(
    async ({ key, saved, lang, consentKey }) => {
      localStorage.clear();
      sessionStorage.clear();
      await new Promise<void>((done, fail) => {
        const req = indexedDB.deleteDatabase("tumbleweed");
        req.onsuccess = () => done();
        req.onerror = () => fail(new Error("could not delete the roster database"));
        req.onblocked = () => fail(new Error("the roster database is still open"));
      });
      localStorage.setItem("tumbleweed-lang", lang);
      localStorage.setItem("tumbleweed-drive-connect-dismissed", "true");
      localStorage.setItem(key, saved);
      localStorage.setItem(consentKey, "yes");
    },
    { key: LOCAL_STORAGE_KEY, saved: serializeShiftStateForStorage(state), lang, consentKey: MODEL_CONSENT_KEY },
  );
}

/** The saved roster, in the app's load order (as free-text-chat.spec.ts). */
async function readStore(page: Page): Promise<{ view: RosterView; gridsDisagree: string[] }> {
  const raw = await page.evaluate(
    ({ key, fallbackKey }) =>
      new Promise<string>((done, fail) => {
        const open = indexedDB.open("tumbleweed", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("kv");
        open.onerror = () => fail(new Error("could not open the roster database"));
        open.onsuccess = () => {
          const db = open.result;
          const get = db.transaction("kv", "readonly").objectStore("kv").get(key);
          get.onerror = () => (db.close(), fail(new Error("could not read the saved roster")));
          get.onsuccess = () => {
            db.close();
            const rec = get.result as { data: string; savedAt: number } | undefined;
            const legacy = localStorage.getItem(key);
            const fallbackAt = Number(localStorage.getItem(fallbackKey));
            done(!rec || (legacy !== null && fallbackAt > rec.savedAt) ? (legacy ?? "null") : rec.data);
          };
        };
      }),
    { key: LOCAL_STORAGE_KEY, fallbackKey: ROSTER_FALLBACK_AT_KEY },
  );
  return viewOfStore(parseStoredShiftState<PersistedShiftData>(raw));
}

/** Reads until the store has not changed for `quietMs`, starting once it differs from `from` (or 5 s passed). */
async function settledStore(page: Page, from?: RosterView, quietMs = 800) {
  const t0 = Date.now();
  let last = await readStore(page);
  while (from && !viewDiff(from, last.view).length && Date.now() - t0 < 5000) {
    await page.waitForTimeout(100);
    last = await readStore(page);
  }
  for (let quiet = Date.now(); Date.now() - quiet < quietMs; ) {
    await page.waitForTimeout(150);
    const now = await readStore(page);
    if (viewDiff(last.view, now.view).length) quiet = Date.now();
    last = now;
  }
  return last;
}

/** The conversation as it is on screen, and whether the assistant is still at work. */
async function thread(page: Page): Promise<{ busy: boolean; messages: Message[] }> {
  return page.evaluate(() => {
    const list = document.querySelector('[data-testid="chat-input"]')?.closest("form")?.previousElementSibling;
    const shown = [...(list?.children ?? [])].filter((el) => el.getAttribute("data-testid") !== "chat-reading") as HTMLElement[];
    const texts = (el: Element, selector: string) => [...el.querySelectorAll<HTMLElement>(selector)].map((x) => x.innerText.trim());
    return {
      busy: !!document.querySelector('[data-testid="chat-reading"]'),
      messages: shown
        .filter((el) => el.innerText.trim() || el.dataset.testid === "chat-card")
        .map((el): Message => {
          const card = el.dataset.testid === "chat-card";
          const options = el.querySelector('[data-testid="chat-question-options"]');
          const yes = el.querySelector<HTMLButtonElement>('[data-testid="chat-yes"]');
          const live = [...(options?.querySelectorAll("button") ?? [])].filter((b) => !b.disabled);
          return {
            kind: card ? "card" : options ? "question" : el.classList.contains("self-end") ? "you" : "text",
            text: el.innerText.trim(),
            rows: card ? texts(el, el.dataset.state === "open" ? "li > div:first-child" : '[data-testid="chat-card-summary"] > div') : [],
            open: card ? el.dataset.state === "open" : live.length > 0,
            yes: !!yes && !yes.disabled,
            buttons: live.map((b) => b.innerText.trim()),
          };
        }),
    };
  });
}

/** Does `act`, then waits for replies after the `count` messages there were; returns the new ones. */
async function replyTo(page: Page, act: () => Promise<void>, own: number, timeoutMs: number): Promise<{ replies: Message[]; s: number }> {
  const count = (await thread(page)).messages.length;
  const t0 = Date.now();
  await act();
  for (;;) {
    const now = await thread(page);
    if (!now.busy && now.messages.length > count + own) return { replies: now.messages.slice(count + own), s: (Date.now() - t0) / 1000 };
    if (Date.now() - t0 > timeoutMs) throw new Error(`no reply after ${timeoutMs / 1000} s`);
    await page.waitForTimeout(50);
  }
}

/** The app opened on the saved roster with the model ready and its calls recorded in `__e2eCalls`. */
async function openAssistant(page: Page): Promise<{ load_s: number; info: Record<string, unknown> | null }> {
  const t0 = Date.now();
  await page.goto(`${BASE}/app/`);
  await expect(page.getByTestId("chat-input")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("chat-input").click(); // the model is loaded once the assistant is used
  // Model mode: the panel shows the model's icon (the rules chat has the plain one)
  await expect(page.getByTestId("chat-model-icon")).toHaveAttribute("data-phase", /ready|error/, { timeout: 10 * 60 * 1000 });
  await page.waitForFunction(() => /ready|error/.test((window as unknown as EvalWindow).__freeText?.engine?.status().phase ?? ""), undefined, { timeout: 30_000 });
  const info = await page.evaluate(() => {
    const w = window as unknown as EvalWindow;
    const hook = w.__freeText!;
    const engine = hook.engine!;
    const status = engine.status();
    if (status.phase !== "ready") throw new Error(`the model did not load: ${status.message ?? status.phase}`);
    w.__e2eCalls = [];
    // the panel's session calls these on this very object
    const { parse, plan } = engine;
    engine.parse = async (fixture, command) => {
      const call: EngineCall = { type: "parse", fixture: structuredClone(fixture), input: hook.render(fixture, command) };
      w.__e2eCalls.push(call);
      try {
        const result = await parse(fixture, command);
        Object.assign(call, { raw: result.raw, ms: result.ms });
        return result;
      } catch (e) {
        call.error = String(e);
        throw e;
      }
    };
    engine.plan = async (fixture, forms, answers) => {
      const call: EngineCall = { type: "plan", fixture: structuredClone(fixture), answers };
      w.__e2eCalls.push(call);
      try {
        return (call.response = await plan(fixture, forms, answers));
      } catch (e) {
        call.error = String(e);
        throw e;
      }
    };
    return hook.info();
  });
  return { load_s: (Date.now() - t0) / 1000, info };
}

const engineCalls = (page: Page) => page.evaluate(() => (window as unknown as EvalWindow).__e2eCalls);

// ------------------------------------------------------------------ the scripted user

/** The button index a gold answer names, or why there is none. The panel shows one button per planner choice, in order. */
function buttonFor(answer: PlannerAnswer, response: PlannerResponse | undefined): { index: number } | { none: string } {
  if (response?.kind !== "question") return { none: "the app itself asked (not the planner)" };
  if (response.reason !== answer.reason) return { none: `the app asked ${response.reason}, the gold answer is to ${answer.reason}` };
  const wanted = answer.choice;
  const names = (c: QuestionChoice): boolean => {
    switch (wanted.type) {
      case "use":
        return "use" in c && c.use === wanted.entry;
      case "create":
        return "create" in c && c.create === wanted.name;
      case "key":
        return "key" in c && c.key === wanted.key;
      case "slot":
        return "slot" in c && c.slot.shift === wanted.shift && (c.slot.day ?? null) === (wanted.day ?? null);
      case "text":
        return false;
    }
  };
  const index = response.answer_mode === "choices" ? response.choices.findIndex(names) : -1;
  return index >= 0 ? { index } : { none: `the question does not offer ${JSON.stringify(wanted)}` };
}

const TYPED = new Set(["create_or_reuse", "which_person", "which_post"]);

function kindOf(replies: Message[], calls: EngineCall[]): ReplyKind {
  const card = replies.find((m) => m.kind === "card");
  if (card) return card.yes || !card.open ? "card" : "blocked_card";
  if (calls.some((c) => c.error)) return "error";
  const last = calls[calls.length - 1];
  if (!last || last.type === "parse") return "not_understood";
  const response = last.response!;
  if (replies.some((m) => m.kind === "question") || response.kind === "question") return "question";
  if (response.kind === "answer") return "answer";
  return response.kind === "refusal" && response.reason === "invalid_forms" ? "not_understood" : "refusal";
}

const goldReplyKind = (gold: GoldResponse): ReplyKind => (gold.kind === "card" ? (gold.confirmable ? "card" : "blocked_card") : gold.kind);

const NO_ACTION_SUB: Record<ReplyKind, string> = {
  card: "card not applied",
  blocked_card: "blocked card",
  question: "asked",
  refusal: "refused",
  answer: "answered",
  not_understood: "not understood",
  error: "error",
};

/** compare.py's verdict on the planner's response in the app; null when Python is not there. */
function sameResponse(predicted: PlannerResponse | undefined, gold: GoldResponse): { same: boolean; differences: string[] } | null {
  if (!predicted) return { same: false, differences: ["no response"] };
  const code = "import json,sys; sys.path.insert(0, sys.argv[1]); from compare import same_response; p, g = json.load(sys.stdin); s, d = same_response(p, g); print(json.dumps({'same': s, 'differences': d[:12]}))";
  try {
    return JSON.parse(execFileSync("python3", ["-c", code, CONTRACT], { input: JSON.stringify([predicted, gold]), encoding: "utf8" }));
  } catch {
    return null;
  }
}

/** How the app's model input differs from the one the model saw on the Mac, by top-level key. */
function inputDiff(app: string, mac: string): Record<string, { app: unknown; mac: unknown }> {
  const [a, m] = [JSON.parse(app), JSON.parse(mac)] as Record<string, unknown>[];
  const out: Record<string, { app: unknown; mac: unknown }> = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(m)])) if (JSON.stringify(a[k]) !== JSON.stringify(m[k])) out[k] = { app: a[k], mac: m[k] };
  return out;
}

/**
 * What differs between the roster the app gives the planner and the test's, besides the shifts' labels.
 * People, posts, assignments and unavailable cells are the app's own reading of the seeded store: they never should.
 */
function plannerRosterDiff(app: Fixture, given: TestFixture): Record<string, { app: unknown; test: unknown }> {
  const out: Record<string, { app: unknown; test: unknown }> = {};
  for (const k of ["weekend", "weekdays", "close", "open"] as const) if (JSON.stringify(app[k]) !== JSON.stringify(given[k])) out[k] = { app: app[k] ?? null, test: given[k] ?? null };
  for (const k of ["mode", "start_date", "today", "people", "posts"] as const) if (JSON.stringify(app[k] ?? null) !== JSON.stringify(given[k] ?? null)) out[k] = { app: app[k], test: given[k] };
  const cells = (list: { person: string; post: string; day: string | null; shift: string }[]) => [...new Set(list.map((c) => `${c.person}|${c.post}|${c.day ?? ""}|${c.shift}`))].sort();
  for (const k of ["assignments", "unavailable"] as const) if (cells(app[k]).join() !== cells(given[k]).join()) out[k] = { app: app[k].length, test: given[k].length };
  return out;
}

// ------------------------------------------------------------------ one item

async function runItem(context: BrowserContext, row: RunRow, fixture: TestFixture, downloads: () => number, onInfo: (info: Record<string, unknown> | null) => void): Promise<ItemRecord> {
  const record: ItemRecord = {
    id: row.id,
    set: row.set,
    lang: row.lang,
    sentence: row.sentence,
    fixture: row.fixture,
    gold_kind: row.gold_kind,
    mac_correct: row.correct,
    mac_e2e_correct: row.e2e_correct,
    class: "harness_error",
  };
  const t0 = Date.now();
  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    // only Date stands still: timers keep running
    await page.clock.setFixedTime(new Date(`${fixture.today}T12:00:00`));
    const seed = seedState(fixture);
    record.shifts_held_by_signature = seed.heldShifts;
    await seedStorage(page, seed.state, row.lang);
    const downloadsBefore = downloads();
    const { load_s, info } = await openAssistant(page);
    onInfo(info);
    Object.assign(record, { load_s, model_downloaded: downloads() > downloadsBefore, model_loaded_from_cache: downloads() === downloadsBefore });

    const before = (await settledStore(page)).view;
    const seedDiff = viewDiff(viewOfFixture(fixture), before);
    if (seedDiff.length) {
      record.seed_diff = seedDiff.slice(0, 20);
      throw new Error(`the app does not hold the seeded roster: ${seedDiff.slice(0, 3).join("; ")}`);
    }

    // ---- the conversation
    const steps: Step[] = [];
    record.steps = steps;
    const note = (did: string, r: { replies: Message[]; s: number }) => {
      steps.push({ did, s: r.s, replies: r.replies.map(({ kind, text, rows, buttons }) => ({ kind, text, rows, buttons })) });
      return r.replies;
    };
    const say = (text: string) =>
      replyTo(
        page,
        async () => {
          await page.getByTestId("chat-input").fill(text);
          await page.getByTestId("chat-send").click();
        },
        1,
        180_000,
      );
    let replies = note("send", await say(row.sentence));
    record.reply_s = steps[0].s;
    let calls = await engineCalls(page);
    const kinds: ReplyKind[] = [kindOf(replies, calls)];
    const answers = [...(row.continuation_answers ?? [])];
    let offered = false;
    let applied = false;
    for (;;) {
      const last = replies[replies.length - 1];
      const card = replies.find((m) => m.kind === "card" && m.open);
      if (card) {
        if (!card.yes) break;
        offered = true;
        // a card that is applied may be followed by no message at all (its own line says so): wait on the card
        const count = (await thread(page)).messages.length;
        const from = Date.now();
        await page.getByTestId("chat-yes").last().click();
        for (;;) {
          const now = await thread(page);
          if (!now.busy && !now.messages.some((m) => m.kind === "card" && m.open)) {
            const added = now.messages.slice(count);
            replies = note("yes", { replies: added.length ? added : now.messages.slice(-1), s: (Date.now() - from) / 1000 });
            break;
          }
          if (Date.now() - from > 5 * 60 * 1000) throw new Error("no result 5 minutes after Yes");
          await page.waitForTimeout(50);
        }
        applied = (await page.getByTestId("chat-card").last().getAttribute("data-state")) === "applied";
        record.card_applied = applied;
        break;
      }
      const question = replies.find((m) => m.kind === "question" && m.open) ?? (kinds[kinds.length - 1] === "question" ? last : undefined);
      const answer = question && answers.shift();
      if (!question || !answer) break;
      const asked = calls[calls.length - 1].response;
      if (answer.choice.type === "text" && asked?.kind === "question" && asked.reason === answer.reason && TYPED.has(asked.reason)) {
        replies = note(`type ${answer.choice.text}`, await say(answer.choice.text));
      } else {
        const button = buttonFor(answer, asked);
        if ("none" in button) {
          record.answer_not_given = button.none;
          break;
        }
        const label = question.buttons[button.index];
        if (label === undefined) throw new Error(`the panel shows ${question.buttons.length} buttons, the answer is number ${button.index + 1}`);
        if (answer.choice.type === "use") {
          const { entry } = answer.choice;
          const name = [...fixture.people, ...fixture.posts].find((x) => x.id === entry)?.name;
          if (label !== name) throw new Error(`button ${button.index + 1} reads "${label}", the answer is ${name}`);
        }
        const options = page.getByTestId("chat-question-options").last();
        replies = note(`tap ${label}`, await replyTo(page, () => options.getByRole("button").nth(button.index).click(), 0, 180_000));
      }
      calls = await engineCalls(page);
      kinds.push(kindOf(replies, calls));
      const tapped = calls[calls.length - 1].response;
      // a tap that only adds people or posts is applied without a card (modelSession.ts `directly`)
      if (tapped?.kind === "card" && !replies.some((m) => m.kind === "card" || m.kind === "question") && tapped.confirmable) {
        const now = await settledStore(page, before);
        if (viewDiff(before, now.view).length) {
          Object.assign(record, { applied_by_tap: true });
          kinds[kinds.length - 1] = "card";
          offered = applied = true;
        }
        break;
      }
    }

    // ---- what the app told the model
    calls = await engineCalls(page);
    const parsed = calls.find((c) => c.type === "parse")!;
    const planned = calls.filter((c) => c.type === "plan");
    const macInput = row.render;
    Object.assign(record, {
      input_identical: parsed.input === macInput,
      ...(parsed.input === macInput ? {} : { input_diff: inputDiff(parsed.input!, macInput) }),
      planner_roster_diff: plannerRosterDiff(parsed.fixture, fixture),
      raw_identical: parsed.raw === row.raw,
      app_raw: parsed.raw ?? null,
      ...(parsed.raw === row.raw ? {} : { mac_raw: row.raw }),
      model_s: parsed.ms === undefined ? null : parsed.ms / 1000,
      model_reads: calls.filter((c) => c.type === "parse").length,
    });
    const errors = calls.flatMap((c) => (c.error ? [`${c.type}: ${c.error}`] : []));
    if (errors.length) record.engine_errors = errors;

    // ---- the saved roster against the gold
    const stored = await settledStore(page, applied ? before : undefined);
    const after = stored.view;
    if (stored.gridsDisagree.length) record.availability_grids_disagree = stored.gridsDisagree;
    const written = viewDiff(before, after);
    const final = row.continuation_gold ?? row.gold;
    const golds = [final, ...(final.alternatives ?? []), ...(row.continuation_gold ? (row.gold.alternatives ?? []) : [])];
    const wanted = golds.filter((g) => g.kind === "card" && g.confirmable).map((g) => expectedAfter(before, g));
    const expectsChange = final.kind === "card" && final.confirmable === true;
    const diffs = wanted.map((w) => expectedDiff(w, before, after));
    const matched = diffs.findIndex((d) => !d.length);
    const response = planned[planned.length - 1]?.response;
    const verdict = sameResponse(response, final);
    const kind = kinds[kinds.length - 1];
    Object.assign(record, {
      reply_kinds: kinds,
      gold_reply_kinds: row.continuation_gold ? [goldReplyKind(row.gold), goldReplyKind(final)] : [goldReplyKind(final)],
      expects_change: expectsChange,
      confirmable_card_offered: offered,
      written_count: written.length,
      written: written.slice(0, 30),
      response_matches_gold: verdict?.same ?? null,
      ...(verdict && !verdict.same ? { response_differences: verdict.differences } : {}),
      ...(response?.kind === "refusal" || response?.kind === "question" ? { app_reason: response.reason } : {}),
      ...(final.reason ? { gold_reason: final.reason } : {}),
    });
    if (expectsChange) {
      const main = wanted[0];
      record.check = main.loose ? "loose" : "exact";
      if (main.loose) record.compared = main.loose;
      if (matched < 0) record.state_diff = diffs[0].slice(0, 30);
    }

    const settle = (cls: ItemClass, why?: string, sub?: string) => Object.assign(record, { class: cls, ...(why ? { why } : {}), ...(sub ? { sub } : {}) });
    if (expectsChange) {
      const noEffect = matched >= 0 && !written.length;
      if (matched >= 0 && written.length) settle("right");
      else if (written.length) settle("wrong_change", diffs[0].slice(0, 5).join("; "));
      else if (noEffect && !wanted[matched].appAsks && verdict?.same) settle("right", "the gold's change has no effect on this roster and the app wrote nothing");
      else {
        const refusedAfterYes = offered && !applied;
        const why = refusedAfterYes ? steps[steps.length - 1].replies.map((r) => r.text).join(" / ") : wanted[0].appAsks ? "the app asks which way (looser / tighter), the gold has no answer" : (record.answer_not_given as string | undefined);
        settle("no_action", why, refusedAfterYes ? "refused after Yes" : NO_ACTION_SUB[kind]);
      }
    } else if (offered || written.length) {
      settle("acted_wrongly", `the gold is ${goldReplyKind(final)}${final.reason ? ` (${final.reason})` : ""}`);
    } else {
      const want = record.gold_reply_kinds as ReplyKind[];
      const fits = kinds.join() === want.join();
      settle(fits ? "right" : "wrong_reply", fits ? undefined : `replied ${kinds.join(" then ")}, the gold is ${want.join(" then ")}`);
    }
  } catch (e) {
    Object.assign(record, { class: "harness_error", why: e instanceof Error ? e.message.split("\n")[0] : String(e) });
    await page.screenshot({ path: join(dirname(REPORT), `free-text-e2e-${row.id}.png`) }).catch(() => undefined);
  } finally {
    if (pageErrors.length) record.page_errors = pageErrors.slice(0, 5);
    await page.close().catch(() => undefined);
    record.total_s = (Date.now() - t0) / 1000;
  }
  return record;
}

// ------------------------------------------------------------------ the report

function countsOf(items: ItemRecord[]) {
  const tally = (list: ItemRecord[]) => {
    const out: Record<string, number> = { all: list.length };
    for (const x of list) out[x.class] = (out[x.class] ?? 0) + 1;
    return out;
  };
  const by = (key: (x: ItemRecord) => string) => Object.fromEntries([...new Set(items.map(key))].sort().map((k) => [k, tally(items.filter((x) => key(x) === k))]));
  const n = (...classes: ItemClass[]) => items.filter((x) => classes.includes(x.class)).length;
  const share = (part: number, of: number) => ({ part, of, share: of ? part / of : null });
  const wroteAndRight = items.filter((x) => x.class === "right" && (x.written_count as number) > 0).length;
  return {
    overall: tally(items),
    by_language: by((x) => x.lang),
    by_input_identical: by((x) => String(x.input_identical ?? "unknown")),
    by_gold_kind: by((x) => x.gold_kind),
    no_action_by: Object.fromEntries([...new Set(items.filter((x) => x.class === "no_action").map((x) => x.sub!))].map((s) => [s, items.filter((x) => x.sub === s).length])),
    of_written_changes_right: share(wroteAndRight, wroteAndRight + n("wrong_change", "acted_wrongly")),
    of_all_items_right: share(n("right"), items.length),
    loose_checks: items.filter((x) => x.check === "loose").length,
    right_without_a_write: items.filter((x) => x.class === "right" && x.expects_change && !x.written_count).map((x) => x.id),
    right_roster_but_card_differs_from_gold: items.filter((x) => x.class === "right" && x.expects_change && x.response_matches_gold === false).map((x) => x.id),
    // the class looks at the kind of a reply only: these replied in the right kind with other content than the gold
    right_kind_but_reply_differs_from_gold: items.filter((x) => x.class === "right" && !x.expects_change && x.response_matches_gold === false).map((x) => x.id),
  };
}

// one browser profile on disk for the whole run: the default throwaway one cannot store the model file, and
// with this one the model is downloaded once and read from the browser's storage for every later item
const test = base.extend({
  context: async ({ playwright, channel, headless, launchOptions }, use) => {
    const profile = mkdtempSync(join(tmpdir(), "free-text-e2e-"));
    const context = await playwright.chromium.launchPersistentContext(profile, { ...launchOptions, channel, headless });
    await use(context);
    await context.close();
    rmSync(profile, { recursive: true, force: true });
  },
});

if (process.env.FREE_TEXT_WEBGPU) {
  test.use({
    channel: "chromium",
    launchOptions: { args: ["--enable-unsafe-webgpu", "--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] },
  });
}

test.describe("free-text assistant end to end on the test commands", () => {
  test.skip(!process.env.FREE_TEXT_BROWSER_CHECK, "set FREE_TEXT_BROWSER_CHECK=1 (needs the model)");
  test.skip(!REFERENCE, "set FREE_TEXT_RUN_REFERENCE to the sample file");

  test("each command leaves the roster its gold response says", async ({ context, browserName }) => {
    test.skip(browserName !== "chromium", "chromium only");
    const data = JSON.parse(readFileSync(REFERENCE!, "utf8")) as { fixtures: Record<string, TestFixture>; rows: RunRow[] };
    const sample = data.rows.filter((r) => r.headline);
    const unknown = (IDS ?? []).filter((id) => !sample.some((r) => r.id === id));
    expect(unknown, "ids that are not headline rows of the sample").toEqual([]);
    const items = new Map<string, ItemRecord>();
    if ((IDS || RESUME) && existsSync(REPORT)) for (const x of (JSON.parse(readFileSync(REPORT, "utf8")) as { items: ItemRecord[] }).items) items.set(x.id, x);
    const asked = IDS ? sample.filter((r) => IDS.includes(r.id)) : sample.slice(0, LIMIT);
    expect(asked.length, "items to run").toBeGreaterThan(0);
    const rows = asked.filter((r) => !RESUME || (items.get(r.id)?.class ?? "harness_error") === "harness_error");
    test.setTimeout((15 + 5 * rows.length) * 60 * 1000);

    // the Vite HMR socket never reaches the server: edits elsewhere do not reload the page mid-run
    await context.routeWebSocket(/./, () => undefined);
    let downloads = 0;
    let modelAddress: string | null = null;
    context.on("request", (req) => {
      if (!/\.gguf(\?|$)/.test(req.url())) return;
      downloads++;
      modelAddress = req.url();
    });
    let engine: Record<string, unknown> | null = null;
    let userAgent: string | null = null;
    const save = () => {
      const list = sample.flatMap((r) => items.get(r.id) ?? []);
      const conditions = { when: new Date().toISOString(), browser: context.browser()?.version() ?? null, user_agent: userAgent, engine, base: BASE, model_address: modelAddress, model_requests: downloads, sample_file: resolve(REFERENCE!) };
      mkdirSync(dirname(REPORT), { recursive: true });
      writeFileSync(REPORT, JSON.stringify({ conditions, counts: countsOf(list), items: list }, null, 1));
      return list;
    };
    for (const row of rows) {
      const record = await runItem(context, row, data.fixtures[row.fixture], () => downloads, (info) => (engine = info ?? engine));
      if (!userAgent) {
        const page = await context.newPage();
        userAgent = await page.evaluate(() => navigator.userAgent);
        await page.close();
      }
      items.set(row.id, record);
      save();
      console.log(`${row.id} ${record.class}${record.sub ? ` (${record.sub})` : ""} ${String(record.reply_s ?? "-")}s/${String(record.total_s)}s${record.input_identical === false ? " input differs" : ""}${record.why ? ` | ${record.why}` : ""}`);
    }
    save();
    console.log(JSON.stringify(countsOf([...items.values()]), null, 1));
    expect(asked.filter((r) => !items.has(r.id)).map((r) => r.id), "items without a record").toEqual([]);
    // a wrong answer is a measurement; a command that never ran (no model, no page) is a broken run
    expect(asked.filter((r) => items.get(r.id)?.class === "harness_error").map((r) => r.id), "commands that could not run").toEqual([]);
  });
});
