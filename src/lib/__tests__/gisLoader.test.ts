// The Google Identity Services script: one load for every caller, ready only once its global exists,
// and a blocked script is a warning, not a "google is not defined" error.
import { readFileSync } from "fs";
import { resolve } from "path";
import { loadGis, __resetGisLoaderForTests, GIS_SCRIPT_ID } from "../gisLoader";

class FakeScript {
  id = "";
  src = "";
  async = false;
  removed = false;
  private handlers: Record<string, (() => void)[]> = {};
  addEventListener(type: string, fn: () => void) {
    (this.handlers[type] ??= []).push(fn);
  }
  fire(type: string) {
    for (const fn of this.handlers[type] ?? []) fn();
  }
  remove() {
    this.removed = true;
  }
}

function env() {
  const scripts: FakeScript[] = [];
  const warnings: string[] = [];
  const win: { google?: any } = {};
  const document = {
    getElementById: (id: string) => scripts.find((s) => s.id === id && !s.removed) ?? null,
    createElement: () => new FakeScript(),
    head: { appendChild: (s: FakeScript) => void scripts.push(s) },
  };
  return { scripts, warnings, win, e: { document: document as any, window: win, warn: (m: string) => void warnings.push(m) } };
}

const oauth2 = { initTokenClient: jest.fn(), revoke: jest.fn() };

beforeEach(() => __resetGisLoaderForTests());

it("the script loading late: every caller waits for it (one tag), and gets the API", async () => {
  const { scripts, win, e } = env();
  const a = loadGis(e);
  const b = loadGis(e); // e.g. StrictMode's second effect run
  expect(a).toBe(b);
  expect(scripts).toHaveLength(1);
  expect(scripts[0].id).toBe(GIS_SCRIPT_ID);
  let settled = false;
  void a.then(() => (settled = true));
  await Promise.resolve();
  expect(settled).toBe(false); // the tag exists, but the script has not run: not ready
  win.google = { accounts: { oauth2 } };
  scripts[0].fire("load");
  expect(await a).toBe(oauth2);
  expect(await b).toBe(oauth2);
});

it("a tag already in the page but not loaded yet (a remount after the module reloaded): waits for its load", async () => {
  const { scripts, win, e } = env();
  const tag = new FakeScript();
  tag.id = GIS_SCRIPT_ID;
  scripts.push(tag);
  const p = loadGis(e);
  win.google = { accounts: { oauth2 } };
  tag.fire("load");
  expect(await p).toBe(oauth2);
  expect(scripts).toHaveLength(1);
});

it("already loaded: no tag added", async () => {
  const { scripts, win, e } = env();
  win.google = { accounts: { oauth2 } };
  expect(await loadGis(e)).toBe(oauth2);
  expect(scripts).toHaveLength(0);
});

it("blocked or offline: null and a warning (no throw); a later call tries again", async () => {
  const { scripts, warnings, win, e } = env();
  const p = loadGis(e);
  scripts[0].fire("error");
  expect(await p).toBeNull();
  expect(warnings).toHaveLength(1);
  expect(scripts[0].removed).toBe(true);
  await Promise.resolve();
  const again = loadGis(e);
  expect(scripts).toHaveLength(2);
  win.google = { accounts: { oauth2 } };
  scripts[1].fire("load");
  expect(await again).toBe(oauth2);
});

it("loaded without the API: null and a warning", async () => {
  const { scripts, warnings, e } = env();
  const p = loadGis(e);
  scripts[0].fire("load");
  expect(await p).toBeNull();
  expect(warnings).toHaveLength(1);
});

it("auth uses the loader and never the bare global", () => {
  const auth = readFileSync(resolve(__dirname, "../auth.tsx"), "utf-8");
  expect(auth).toContain("loadGis()");
  expect(auth).not.toMatch(/(^|[^.\w])google\.accounts\.oauth2\.(initTokenClient|revoke)\(/m);
});
