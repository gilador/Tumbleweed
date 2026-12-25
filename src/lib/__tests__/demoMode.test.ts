/**
 * The demo's engine room: loading lib/demoMode swaps the storage and silences other tabs' storage events,
 * and nothing is saved, synced or opened in demo mode. Every case loads its modules anew on a fake window.
 */
import { readFileSync } from "fs";
import { resolve } from "path";

const globals = globalThis as { window?: unknown };

function fakeStorage(entries: Record<string, string>) {
  const values = new Map(Object.entries(entries));
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

/** A page at `search`, in a frame when `top` is another window; its real storage holds the visitor's own data. */
function openPage(search: string, frame: "none" | "framed" | "blocked" = "none") {
  const real = {
    local: fakeStorage({ "tumbleweed-lang": "he", tumbleweed_google_access_token: "secret" }),
    session: fakeStorage({ mark: "1" }),
  };
  const target = new EventTarget();
  const win = {
    location: { search },
    localStorage: real.local as unknown as Storage,
    sessionStorage: real.session as unknown as Storage,
    addEventListener: target.addEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
  };
  Object.defineProperty(win, "self", { value: win });
  Object.defineProperty(win, "top", {
    get() {
      if (frame === "blocked") throw new Error("cross-origin");
      return frame === "framed" ? {} : win;
    },
  });
  globals.window = win;
  return { win, real };
}

function load<T extends object>(path: string): T {
  let loaded: T | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<T>(path);
  });
  return loaded!;
}
const loadDemoMode = () => load<typeof import("../demoMode")>("../demoMode");
const loadState = () => load<typeof import("../localLoadState")>("../localLoadState");

afterEach(() => {
  delete globals.window;
});

describe("when it is the demo", () => {
  it.each([
    ["", "none", false],
    ["?demo=0", "none", false],
    ["?demo=1", "none", true],
    ["", "framed", true],
    ["", "blocked", true],
  ] as const)("address %j, frame %s: %s", (search, frame, expected) => {
    openPage(search, frame);
    const { isDemo, isFramed } = loadDemoMode();
    expect(isDemo).toBe(expected);
    expect(isFramed).toBe(frame !== "none");
  });

  it("takes the language from the address, English without a known one", () => {
    const languageAt = (search: string) => {
      openPage(search);
      return loadDemoMode().demoLanguage;
    };
    expect(["?demo=1&lang=he", "?demo=1&lang=en", "?demo=1", "?demo=1&lang=fr"].map(languageAt)).toEqual(["he", "en", "en", "en"]);
  });

  it("without a window (unit tests, tools) it is not the demo", () => {
    expect(loadDemoMode().isDemo).toBe(false);
  });
});

describe("the storage swap", () => {
  it("starts from the demo's own keys and never touches the real storage", () => {
    const { win, real } = openPage("?demo=1&lang=en");
    const before = [new Map(real.local.values), new Map(real.session.values)];
    loadDemoMode();

    expect(win.localStorage.length).toBe(2);
    expect(win.localStorage.getItem("tumbleweed-lang")).toBe("en");
    expect(win.localStorage.getItem("tumbleweed-drive-connect-dismissed")).toBe("true");
    expect(win.localStorage.getItem("tumbleweed_google_access_token")).toBeNull();
    expect(win.sessionStorage.length).toBe(0);

    win.localStorage.setItem("tumbleweed-lang", "he");
    win.sessionStorage.setItem("mark", "2");
    expect([real.local.values, real.session.values]).toEqual(before);
  });

  it("leaves the real storage reachable for the visitor's answer about analytics, and does without where it is blocked", () => {
    const { real } = openPage("?demo=1");
    expect(loadDemoMode().visitorStorage()).toBe(real.local);

    const { win } = openPage("?demo=1");
    Object.defineProperty(win, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    expect(loadDemoMode().visitorStorage()).toBeNull();
    expect(win.localStorage.getItem("tumbleweed-lang")).toBe("en");
  });

  it("behaves like the browser's storage", () => {
    const { win } = openPage("?demo=1");
    loadDemoMode();
    const storage = win.sessionStorage;
    storage.setItem("a", "1");
    storage.setItem("b", "2");
    storage.setItem("a", 3 as unknown as string);
    expect([storage.length, storage.key(0), storage.key(1), storage.key(2)]).toEqual([2, "a", "b", null]);
    expect(storage.getItem("a")).toBe("3");
    storage.removeItem("a");
    expect(storage.getItem("a")).toBeNull();
    storage.clear();
    expect(storage.length).toBe(0);
  });

  it("the real app keeps the browser's storage", () => {
    const { win, real } = openPage("?lang=en");
    loadDemoMode();
    expect(win.localStorage).toBe(real.local);
    expect(win.sessionStorage).toBe(real.session);
  });
});

it.each([
  ["?demo=1", 0],
  ["", 1],
])("another tab's storage events at %j reach the app's listeners %i time(s)", (search, times) => {
  const { win } = openPage(search);
  loadDemoMode();
  const listener = jest.fn();
  win.addEventListener("storage", listener);
  win.dispatchEvent(new Event("storage"));
  expect(listener).toHaveBeenCalledTimes(times);
});

describe("nothing is saved or synced", () => {
  const STATES = ["pending", "loaded", "fresh", "failed", "newer", "malformed", "demo"] as const;

  it("in the demo, whatever the load state", () => {
    openPage("?demo=1");
    const store = loadState();
    store.noteUnreadableBackup("kept");
    for (const state of STATES) {
      store.setLocalLoadState(state);
      expect([state, store.localSaveAllowed(), store.localDataSyncable(state)]).toEqual([state, false, false]);
    }
  });

  it("while the real app saves and syncs as before", () => {
    openPage("");
    const store = loadState();
    expect(store.localSaveAllowed()).toBe(true);
    expect(STATES.filter(store.localDataSyncable)).toEqual(["loaded", "fresh"]);
  });

  it("and the roster database is not there", () => {
    const holder = globalThis as { indexedDB?: unknown };
    holder.indexedDB = {};
    try {
      openPage("?demo=1");
      expect(load<typeof import("../rosterStore")>("../rosterStore").isRosterStoreSupported()).toBe(false);
      openPage("");
      expect(load<typeof import("../rosterStore")>("../rosterStore").isRosterStoreSupported()).toBe(true);
    } finally {
      delete holder.indexedDB;
    }
  });
});

it("main.tsx loads it before every other module", () => {
  const main = readFileSync(resolve(__dirname, "../../main.tsx"), "utf8");
  expect(/^import .*$/m.exec(main)?.[0]).toContain('from "./lib/demoMode"');
  const demoMode = readFileSync(resolve(__dirname, "../demoMode.ts"), "utf8");
  expect(demoMode).not.toMatch(/^import /m);
});
