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
  }
}

const LIBRARY_SOURCE = (olderFile: boolean) => `
  const older = { url: "https://example.test/older.gguf", size: 1, files: [], open: async () => [], remove: async () => {} };
  export class Wllama {
    static getLibllamaVersion() { return "fake"; }
    modelManager = {
      getModels: async () => ${olderFile ? "[older]" : "[]"},
      getModelOrDownload: async ({ url }, { progressCallback }) => {
        progressCallback({ loaded: 25 * 1024 * 1024, total: 100 * 1024 * 1024 });
        const failure = await window.suiteDownload();
        if (failure !== null) throw new Error(failure);
        return { ...older, url };
      },
    };
    setCompat() {}
    async loadModel() {}
    async exit() {}
    isMultithread() { return false; }
    getNumThreads() { return 1; }
    async createChatCompletion({ messages }) {
      const content = await window.suiteRead(JSON.parse(messages.at(-1).content).command);
      return { choices: [{ message: { content }, finish_reason: "stop" }] };
    }
  }
`;

/** Call before openApp. */
export async function fakeModel(page: Page, { reads = READS, download, olderFile = false, agreed = true }: FakeModel = {}) {
  if (agreed) await page.addInitScript((key) => localStorage.setItem(key, "yes"), MODEL_CONSENT_KEY);
  await page.exposeFunction("suiteDownload", async () => {
    try {
      await download?.();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  });
  await page.exposeFunction("suiteRead", (command: string) => {
    const read = reads[command];
    if (read === undefined) throw new Error(`No fake reading of "${command}"`);
    return read === null ? "?" : JSON.stringify(read);
  });
  await page.route(MODEL_LIBRARY, (route) =>
    route.fulfill({ contentType: "text/javascript", body: LIBRARY_SOURCE(olderFile) })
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

/** The panel reads with the old rules parser until it has its engine, so an enabled Send alone does not say "ready". */
export async function sendCommand(page: Page, command: Command) {
  await page.waitForFunction(
    () => (window as { __freeText?: FreeTextDevHook }).__freeText?.engine?.status().phase === "ready",
    undefined,
    { timeout: 30_000 }
  );
  await page.getByTestId("chat-input").fill(command);
  await expect(page.getByTestId("chat-send")).toBeEnabled();
  await page.getByTestId("chat-send").click();
}

/** The browser's data saver is on. Call before openApp. */
export async function turnOnDataSaver(page: Page) {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } })
  );
}

/** A download that waits until it is told to end. */
export function heldDownload() {
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));
  return { download: () => finished, finish };
}
