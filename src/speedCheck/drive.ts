/**
 * Presses the app's own buttons and times what the user would see. Everything is found by the test ids the
 * feature tests use, on the desktop and the phone layout alike.
 */
import { getLastParse } from "../chat/model/parseDebug";
import { recordFrames, type Smoothness } from "./frames";
import type { ModelLoad, Reply, Solve, Together } from "./report";

const REPLY_LIMIT_MS = 10 * 60_000;
const SOLVE_LIMIT_MS = 5 * 60_000;
const LOAD_LIMIT_MS = 60 * 60_000;

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`[data-testid="${id}"]`);

/** Resolves with the first value `read` gives, checked on every change of the page. */
function when<T>(what: string, read: () => T | null | undefined | false, limitMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const settle = (end: () => void) => {
      observer.disconnect();
      clearTimeout(limit);
      end();
    };
    const check = () => {
      try {
        const value = read();
        if (value) settle(() => resolve(value));
      } catch (e) {
        settle(() => reject(e));
      }
    };
    const observer = new MutationObserver(check);
    const limit = setTimeout(() => settle(() => reject(new Error(`${what}: nothing after ${limitMs / 1000} s`))), limitMs);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    check();
  });
}

/** Two frames: the change is on the screen, not only in the page. */
const drawn = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

async function withFrames<T>(work: () => Promise<T>): Promise<[T, Smoothness | null]> {
  const stop = recordFrames();
  try {
    const result = await work();
    return [result, stop()];
  } catch (e) {
    stop();
    throw e;
  }
}

/** The app's own diagnostics (?diag=1), the only place both layouts show the model's state. */
const diag = () => byId("chat-diag")?.textContent ?? "";
const phase = () => /phase: (\w+)/.exec(diag())?.[1];
export const modelRunsOn = () => /backend: (.*?)multiThread/.exec(diag().replace(/\n/g, ""))?.[1] ?? null;

/** The app loads the model at the first press in the message box, and unloads it when unused: this is that press. */
const pressInput = () => byId("chat-input")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

async function awake(): Promise<void> {
  pressInput();
  await when("the assistant to wake up", () => phase() === "ready", REPLY_LIMIT_MS);
}

export async function appReady(): Promise<void> {
  await when("the app", () => byId("find-schedule-button"), 60_000);
}

/** Null when the app does not offer the assistant on this device. */
export async function loadModel(): Promise<ModelLoad | null> {
  let overNetwork = false;
  await when("the assistant", () => (phase() ?? "idle") !== "idle", 60_000);
  if (phase() === "unsupported") return null;
  const [times, frames] = await withFrames(async () => {
    const from = performance.now();
    let starting = from;
    await when(
      "loading the model",
      () => {
        const now = phase();
        if (now === "asleep") pressInput();
        const [, got, size] = /downloading (\d+) \/ (\d+) MB/.exec(diag()) ?? [];
        if (Number(got) > 0 && Number(got) < Number(size)) overNetwork = true;
        if (now === "starting" && starting === from) starting = performance.now();
        if (now === "error" || now === "needsDownload") throw new Error(/phase: ([^\n]*)/.exec(diag())![1]);
        return now === "ready";
      },
      LOAD_LIMIT_MS
    );
    return { readyMs: performance.now() - from, startMs: performance.now() - starting };
  });
  return { from: overNetwork ? "download" : "storage", ...times, frames };
}

/** The week is empty and the message of the run before is gone, so the next message is the next run's. */
async function prepareWeek(): Promise<void> {
  await clearWeek();
  await when("the last message to close", () => !document.querySelector("[data-toast-style]"), 30_000);
}

async function solveWeek(): Promise<Solve> {
  const button = byId("find-schedule-button")!;
  const from = performance.now();
  button.click();
  const text = await when(
    "finding a schedule",
    () => {
      const toasts = [...document.querySelectorAll<HTMLElement>("[data-toast-style]")];
      return toasts.find((t) => t.getAttribute("role") === "alert" || /optimized successfully/.test(t.textContent ?? ""))?.textContent;
    },
    SOLVE_LIMIT_MS
  );
  await drawn();
  const clickToFilledMs = performance.now() - from;
  if (!/optimized successfully/.test(text)) throw new Error(`the week was not filled: ${text}`);
  return { clickToFilledMs, appFigure: /\((\d[^)]*)\)/.exec(text)?.[1] ?? null };
}

const CLEAR_TITLE = "Clear All Assignments?";

async function clearWeek(): Promise<void> {
  if (byId("find-schedule-button")?.getAttribute("aria-disabled") !== "true") return;
  (byId("clear-assignments-button") ?? document.querySelector<HTMLElement>(`button[title="${CLEAR_TITLE}"]`))?.click();
  const confirm = await when(
    "the clear question",
    () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent === "Clear"),
    10_000
  );
  confirm.click();
  await when(
    "an empty week",
    () => !confirm.isConnected && byId("find-schedule-button")?.getAttribute("aria-disabled") !== "true",
    10_000
  );
  await drawn();
}

async function ask(command: string): Promise<Reply> {
  await awake();
  const input = byId<HTMLInputElement>("chat-input")!;
  // React keeps its own copy of the value: set it the way typing does
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, command);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  const send = await when("the Send button", () => {
    const button = byId<HTMLButtonElement>("chat-send");
    return button && !button.disabled && button;
  }, 10_000);
  const from = performance.now();
  send.click();
  const thread = (await when("the assistant to start reading", () => byId("chat-reading"), 10_000)).parentElement!;
  await when("a reply", () => !byId("chat-reading"), REPLY_LIMIT_MS);
  await drawn();
  const sendToReplyMs = performance.now() - from;
  const parse = getLastParse();
  if (parse.state !== "done") throw new Error(`no answer to "${command}": ${parse.state === "failed" ? parse.error : parse.state}`);
  const answer = [...thread.children].map((el) => el.textContent ?? "").filter(Boolean).pop() ?? "";
  const { ms, promptTokens, cachedTokens, outputTokens } = parse.result;
  return {
    command,
    sendToReplyMs,
    modelMs: ms,
    promptTokens: promptTokens ?? null,
    cachedTokens: cachedTokens ?? null,
    outputTokens: outputTokens ?? null,
    answer: answer.slice(0, 120),
  };
}

/** No to every change, so that each sentence is about the same roster. */
async function dismissCard(): Promise<void> {
  byId("chat-no")?.click();
  await when("the card to close", () => !byId("chat-no"), 10_000);
}

export async function solveAlone() {
  await prepareWeek();
  return withFrames(solveWeek);
}

export async function askAlone(command: string) {
  const timed = await withFrames(() => ask(command));
  await dismissCard();
  return timed;
}

export async function askWhileSolving(command: string): Promise<Together> {
  await prepareWeek();
  await awake();
  const stop = recordFrames();
  const both = [ask(command), solveWeek()] as const;
  // only while both run: a long reply would hide what happened during the short solve
  const [frames, reply, solve] = await Promise.all([Promise.race(both).then(stop), ...both]);
  await dismissCard();
  return { reply, solve, overlapMs: Math.min(reply.sendToReplyMs, solve.clickToFilledMs), frames };
}

export const rest = async (ms: number) => (await withFrames(() => new Promise((resolve) => setTimeout(resolve, ms))))[1];
