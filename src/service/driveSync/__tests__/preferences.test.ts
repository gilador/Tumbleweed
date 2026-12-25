// The analytics id in preferences.json: adopted, written once, removed. One fake file, any number of browsers.
import { createHash } from "node:crypto";
import type { DrivePreferences } from "../../../lib/localStorageUtils";

let store = new Map<string, string>();
Object.defineProperty(global, "localStorage", {
  value: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  },
});
Object.defineProperty(global, "window", { value: { addEventListener: jest.fn(), removeEventListener: jest.fn() } });

import { ANALYTICS_CONSENT_KEY, ANALYTICS_ID_KEY, saveAnalyticsChoice } from "../../../lib/analyticsConsent";
import { removeAnalyticsId, syncPreferences, withAnalyticsId, writePreferences } from "../preferences";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

function drive(file: Record<string, unknown> | null = null) {
  const fake = {
    file,
    writes: 0,
    downloads: 0,
    // like Drive's: the same content has the same version
    version: () => `md5:${createHash("md5").update(JSON.stringify(fake.file)).digest("hex")}`,
    find: async () => (fake.file ? { id: "p", version: fake.version() } : null),
    download: async (): Promise<unknown> => {
      fake.downloads++;
      return structuredClone(fake.file);
    },
    save: async (preferences: DrivePreferences) => {
      fake.writes++;
      fake.file = JSON.parse(JSON.stringify(preferences));
      return { id: "p", version: fake.version() };
    },
  };
  return fake;
}

/** A browser of its own: `use()` makes its storage the current one. */
function browser(choice: { visits: boolean; usage: boolean } | null, id?: string) {
  const own = new Map<string, string>();
  const use = () => void (store = own);
  use();
  if (choice) saveAnalyticsChoice(choice);
  if (id) own.set(ANALYTICS_ID_KEY, id);
  const applied: DrivePreferences[] = [];
  return {
    applied,
    id: () => own.get(ANALYTICS_ID_KEY),
    sync: (io: ReturnType<typeof drive>) => {
      use();
      return syncPreferences(io, () => ({ theme: "light", lang: "en" }), (p) => applied.push(p));
    },
    use,
    stored: () => JSON.stringify([...own]),
  };
}

const ON = { visits: true, usage: true };
const OFF = { visits: false, usage: false };

describe("syncPreferences", () => {
  it("no file yet: writes it once, with the id", async () => {
    const io = drive();
    const one = browser(ON, A);
    await one.sync(io);
    await one.sync(io);
    await one.sync(io);
    expect(io.file).toEqual({ theme: "light", lang: "en", analyticsId: A });
    expect(io.writes).toBe(1);
    expect(one.applied).toEqual([]);
  });

  it("an older file without the id: one write adds it and keeps every other field", async () => {
    const io = drive({ theme: "dark", lang: "he", settings: { shareDebugInfo: false } });
    const one = browser(ON, A);
    await one.sync(io);
    await one.sync(io);
    expect(io.file).toEqual({ theme: "dark", lang: "he", settings: { shareDebugInfo: false }, analyticsId: A });
    expect(io.writes).toBe(1);
    expect(one.applied).toHaveLength(1);
  });

  it("an id on Drive wins: the second browser takes it, without a write", async () => {
    const io = drive({ theme: "light", lang: "en", analyticsId: A });
    const two = browser(ON, B);
    await two.sync(io);
    await two.sync(io);
    expect(two.id()).toBe(A);
    expect(io.writes).toBe(0);
  });

  it("two browsers that both have an id settle on one, with no writing back and forth", async () => {
    const io = drive();
    const one = browser(ON, A);
    const two = browser(ON, B);
    for (let i = 0; i < 4; i++) {
      await one.sync(io);
      await two.sync(io);
    }
    expect([one.id(), two.id()]).toEqual([A, A]);
    expect(io.writes).toBe(1);
  });

  it.each([["off", OFF], ["not answered", null]])("visits %s: the id is neither taken nor written", async (_, choice) => {
    const io = drive({ theme: "light", lang: "en", analyticsId: A });
    const one = browser(choice);
    await one.sync(io);
    expect(one.id()).toBeUndefined();
    expect(io.writes).toBe(0);

    const empty = drive();
    await browser(choice).sync(empty);
    expect(empty.file).toEqual({ theme: "light", lang: "en" });
  });

  it("anything on Drive that is not a random id is not used", async () => {
    const io = drive({ theme: "light", lang: "en", analyticsId: "dana@example.test" });
    const one = browser(ON, A);
    await one.sync(io);
    expect(one.id()).toBe(A);
    expect(io.file).toMatchObject({ analyticsId: A });
  });
});

describe("downloads", () => {
  const FILE = { theme: "light", lang: "he", analyticsId: A };

  it.each([["on", ON], ["off", OFF], ["not answered", null]])("visits %s: once per version", async (_, choice) => {
    const io = drive(FILE);
    const one = browser(choice);
    await one.sync(io);
    await one.sync(io);
    expect(io.downloads).toBe(1);

    io.file = { ...FILE, theme: "dark" };
    await one.sync(io);
    await one.sync(io);
    expect(io.downloads).toBe(2);
    expect(one.applied.map((p) => p.theme)).toEqual(["light", "dark"]);
  });

  it("what this browser wrote is not downloaded", async () => {
    const io = drive();
    const one = browser(ON, A);
    await one.sync(io);
    await writePreferences(io, { theme: "dark", lang: "he" });
    await one.sync(io);
    expect(io.downloads).toBe(0);
    expect(io.file).toEqual({ theme: "dark", lang: "he", analyticsId: A });
  });

  it("a failed one is tried again", async () => {
    const io = drive(FILE);
    const one = browser(null);
    const { download } = io;
    io.download = () => Promise.reject(new Error("FAILED"));
    await expect(one.sync(io)).rejects.toThrow("FAILED");
    expect(io.writes).toBe(0);
    io.download = download;
    await one.sync(io);
    expect(one.applied).toHaveLength(1);
  });

  it("agreeing to count takes the id of a version already seen, and applies nothing again", async () => {
    const io = drive(FILE);
    const one = browser(null);
    await one.sync(io);
    saveAnalyticsChoice(ON);
    await one.sync(io);
    expect(one.id()).toBe(A);
    expect(io.writes).toBe(0);
    expect(one.applied).toHaveLength(1);
  });

  it("visits off and on again: the new id is written", async () => {
    const io = drive();
    const one = browser(ON, A);
    await one.sync(io);
    saveAnalyticsChoice(OFF);
    await removeAnalyticsId(io);
    saveAnalyticsChoice(ON);
    await one.sync(io);
    expect(one.id()).not.toBe(A);
    expect(io.file).toMatchObject({ analyticsId: one.id() });
  });
});

describe("pushing a changed preference", () => {
  const preferences = { theme: "dark", lang: "en" };

  it("carries the id with visits on, and leaves it out with visits off", () => {
    browser(ON, A).use();
    expect(withAnalyticsId(preferences, B)).toEqual({ ...preferences, analyticsId: A });
    browser(OFF).use();
    expect(withAnalyticsId(preferences, B)).toEqual(preferences);
  });

  it("puts back the id it saw when this browser was not asked yet", () => {
    browser(null).use();
    expect(withAnalyticsId(preferences, A)).toEqual({ ...preferences, analyticsId: A });
    expect(store.has(ANALYTICS_ID_KEY)).toBe(false);
    expect(store.has(ANALYTICS_CONSENT_KEY)).toBe(false);
  });

  it("not asked yet: the id on Drive now is kept, and never stored here", async () => {
    const io = drive({ theme: "light", lang: "he", analyticsId: A });
    const one = browser(null);
    await one.sync(io);
    io.file = { theme: "light", lang: "he", analyticsId: B };
    await writePreferences(io, { theme: "dark", lang: "he" });
    expect(io.file).toEqual({ theme: "dark", lang: "he", analyticsId: B });
    expect(one.stored()).not.toMatch(new RegExp(`${A}|${B}`));
  });
});

describe("removeAnalyticsId", () => {
  it("takes only the id out, and does not write when there is none", async () => {
    browser(OFF).use();
    const io = drive({ theme: "dark", lang: "he", analyticsId: A });
    await removeAnalyticsId(io);
    await removeAnalyticsId(io);
    expect(io.file).toEqual({ theme: "dark", lang: "he" });
    expect(io.writes).toBe(1);
    await removeAnalyticsId(drive());
  });
});
