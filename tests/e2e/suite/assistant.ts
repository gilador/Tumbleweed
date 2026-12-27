import type { Page } from "@playwright/test";
import type { FormsDoc } from "../../../src/chat/model/contractTypes";
import type { FreeTextDevHook } from "../../../src/chat/model/engineDevHook";
import { MODEL_CONSENT_KEY } from "../../../src/chat/model/modelCache";
import { expect } from "./fixtures";

/** Engine and planner stay real except wllama, the library that downloads and runs the model file. */
const MODEL_LIBRARY = "**/@wllama/wllama/esm/index.js*";

export interface FakeModel {
  /** What the model reads in each command (default READS); null: output that is no command. */
  reads?: Record<string, FormsDoc | null>;
  /** Runs at each download, a quarter of the way; the download ends when it does and fails when it throws. */
  download?: () => Promise<void>;
  /** Runs while the model is loaded into memory; the load ends when it does. */
  start?: () => Promise<void>;
  /** The model is unloaded during `start`: true, as when the library has no worker to stop yet, and the load still ends. Default: the load fails. */
  startOutlivesExit?: boolean;
  /** Runs during each reading; the reading ends when it does, or fails when the model is unloaded. */
  read?: () => Promise<void>;
  /** As Safari does, an unload during a reading takes effect only after the current step, which ends when this does; no other model fits in memory until then. */
  stopsLate?: () => Promise<void>;
  /** An older model file is on the device, so the download is an update. */
  olderFile?: boolean;
  /** false: nobody agreed to the first download yet, so the assistant asks. */
  agreed?: boolean;
}

/** openApp storage of a person who agreed to the first download. */
export const AGREED = { [MODEL_CONSENT_KEY]: "yes" };

declare global {
  interface Window {
    suiteDownload(): Promise<string | null>;
    suiteRead(command: string): Promise<string>;
    suiteStart(): Promise<void>;
    suiteStep(): Promise<void>;
    /** Loads into memory asked for, models in memory now, and the most there were at once. */
    suiteModel: { starts: number; live: number; most: number };
  }
}

const LIBRARY_SOURCE = (olderFile: boolean, startOutlivesExit: boolean, stopsLate: boolean) => `
  const older = { url: "https://example.test/older.gguf", size: 1, files: [], open: async () => [], remove: async () => {} };
  const files = ${olderFile ? "[older]" : "[]"};
  window.suiteModel = { starts: 0, live: 0, most: 0 };
  export class Wllama {
    exits = [];
    loaded = false;
    /** The promise, or a failure once exit() is called. */
    untilExit(promise) {
      return Promise.race([promise, new Promise((_, reject) => this.exits.push(() => reject(new Error("The model was unloaded"))))]);
    }
    static getLibllamaVersion() { return "fake"; }
    modelManager = {
      getModels: async () => [...files],
      getModelOrDownload: async ({ url }, { progressCallback }) => {
        const cached = files.find((f) => f.url === url);
        if (cached) return cached;
        progressCallback({ loaded: 25 * 1024 * 1024, total: 100 * 1024 * 1024 });
        const failure = await window.suiteDownload();
        if (failure !== null) throw new Error(failure);
        files.push({ ...older, url });
        return files.at(-1);
      },
    };
    setCompat() {}
    async loadModel() {
      window.suiteModel.starts++;
      if (${stopsLate} && window.suiteModel.live > 0) throw new Error("Failed to load model");
      await ${startOutlivesExit ? "window.suiteStart()" : "this.untilExit(window.suiteStart())"};
      this.loaded = true;
      window.suiteModel.live++;
      window.suiteModel.most = Math.max(window.suiteModel.most, window.suiteModel.live);
    }
    async exit() {
      if (this.loaded) {
        if (${stopsLate} && this.reading) window.suiteStep().then(() => window.suiteModel.live--);
        else window.suiteModel.live--;
      }
      this.loaded = false;
      this.exits.splice(0).forEach((fail) => fail());
    }
    isMultithread() { return false; }
    getNumThreads() { return 1; }
    async createChatCompletion({ messages, abortSignal }) {
      const aborted = new Promise((_, reject) =>
        abortSignal?.addEventListener("abort", () => window.suiteStep().then(() => reject(new Error("aborted"))))
      );
      this.reading = true;
      try {
        const content = await this.untilExit(Promise.race([window.suiteRead(JSON.parse(messages.at(-1).content).command), aborted]));
        return { choices: [{ message: { content }, finish_reason: "stop" }] };
      } finally {
        this.reading = false;
      }
    }
  }
`;

/** Call before openApp. */
export async function fakeModel(page: Page, { reads = READS, download, start, startOutlivesExit = false, read, stopsLate, olderFile = false, agreed = true }: FakeModel = {}) {
  if (agreed) await page.addInitScript((key) => localStorage.setItem(key, "yes"), MODEL_CONSENT_KEY);
  await page.exposeFunction("suiteDownload", async () => {
    try {
      await download?.();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
  await page.exposeFunction("suiteStart", async () => start?.());
  await page.exposeFunction("suiteStep", async () => stopsLate?.());
  await page.exposeFunction("suiteRead", async (command: string) => {
    const forms = reads[command];
    if (forms === undefined) throw new Error(`No fake reading of "${command}"`);
    await read?.();
    return forms === null ? "?" : JSON.stringify(forms);
  });
  await page.route(MODEL_LIBRARY, (route) =>
    route.fulfill({ contentType: "text/javascript", body: LIBRARY_SOURCE(olderFile, startOutlivesExit, stopsLate !== undefined) })
  );
}

const said = (...names: string[]) => names.map((name) => ({ said: name }));
const shift = (name: string) => [{ days: "all", shifts: [name], from: null, until: null }];
const assign = (who: string, where: string, when: string) => ({
  form: "assign",
  who: said(who),
  where: said(where),
  when: shift(when),
  except: [],
});

/** Commands and what the model reads in them. */
export const READS = {
  "put emma on kitchen in the morning": { forms: [assign("emma", "kitchen", "morning")] },
  "put liam on bar at noon": { forms: [assign("liam", "bar", "noon")] },
  "put dana on bar at noon": { forms: [assign("dana", "bar", "noon")] },
  "emma can't work in the morning": { forms: [{ form: "cant_work", who: said("emma"), when: shift("morning"), except: [] }] },
  "remove liam, forget the rest": { forms: [{ form: "remove_person", name: said("liam")[0] }], about_card: "new" },
  "add zoe": { forms: [{ form: "add_person", name: said("zoe")[0], store_as: "zoe" }] },
  // names and roles the real model has misread (issues 89, 90 and 119)
  "add Dana": { forms: [{ form: "add_person", name: said("Dana")[0], store_as: "דנה" }] },
  "להוסיף את אמה לצוות": { forms: [{ form: "add_person", name: said("אמה")[0], store_as: "Ammie" }] },
  "Emma is a bartender": { forms: [{ form: "rename", name: said("Emma")[0], store_as: "Bartender" }] },
  "fill the roster": { forms: [{ form: "fill_roster" }] },
  "who is on kitchen": { forms: [{ form: "query", kind: "who_is_on", where: said("kitchen"), when: [] }] },
  "open a late shift from 23:00 to 03:00": {
    forms: [{ form: "not_supported", said: "open a late shift from 23:00 to 03:00", why: "custom_shift" }],
  },
  "what a lovely day": null,
} satisfies Record<string, FormsDoc | null>;

export type Command = keyof typeof READS;

const modelIsUsable = () => ["asleep", "ready"].includes((window as { __freeText?: FreeTextDevHook }).__freeText?.engine?.status().phase ?? "");

/** The panel reads with the old rules parser until it has its engine, so an enabled Send alone does not say that the model reads. */
export async function sendUnprepared(page: Page, command: Command) {
  await page.waitForFunction(modelIsUsable, undefined, { timeout: 30_000 });
  await page.getByTestId("chat-input").fill(command);
  await expect(page.getByTestId("chat-send")).toBeEnabled();
  await page.getByTestId("chat-send").click();
}

/** Wakes the model first, so that what follows does not wait for a start. */
export async function sendCommand(page: Page, command: Command) {
  await page.waitForFunction(modelIsUsable, undefined, { timeout: 30_000 });
  await page.getByTestId("chat-input").click();
  await awake(page.getByTestId("chat-model-state")).toHaveAttribute("data-phase", "ready");
  await sendUnprepared(page, command);
}

/** The browser's data saver is on. Call before openApp. */
export async function turnOnDataSaver(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } })
  );
}

/** The page reports this much memory, in gigabytes, as Chrome does. Call before openApp. */
export async function reportMemory(page: Page, deviceMemory: number) {
  await page.addInitScript((value) => Object.defineProperty(navigator, "deviceMemory", { configurable: true, value }), deviceMemory);
}

/** From here on the page cannot tidy up what it stored, so a reload looks to the next page as if this one had crashed. */
export const dieWithoutNotice = (page: Page) => page.evaluate(() => void (Storage.prototype.removeItem = () => {}));

/** A download that waits until it is told to end. */
export function heldDownload() {
  const { step, finish } = held();
  return { download: step, finish };
}

/** A step of the fake model that waits until it is told to end. */
export function held() {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  return { step: () => finished, finish };
}

/** For what waits until the model is awake: the planner starts for real in each wake, and takes seconds. */
export const awake = expect.configure({ timeout: 30_000 });

/** Loads into memory asked for, and models in memory now. The library is loaded with the engine, so 0 before it. */
export const modelRuns = (page: Page) => page.evaluate(() => ({ starts: window.suiteModel?.starts ?? 0, live: window.suiteModel?.live ?? 0 }));

/** The app goes to the background, or is shown again. */
export async function setHidden(page: Page, hidden: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}
