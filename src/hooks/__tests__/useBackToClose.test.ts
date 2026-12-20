// useBackToClose: the history logic runs against a fake window whose traversals are asynchronous, like a
// browser's (history.go() returns at once; popstate arrives later). The React glue is checked as source.

import { readFileSync } from "fs";
import { resolve } from "path";
import { createBackStack, BACK_TO_CLOSE_KEY, PopStateLike } from "../useBackToClose";

class FakeWindow {
  entries: { state: unknown; url: string }[] = [{ state: null, url: "/tumbleweed/?x=1#top" }];
  index = 0;
  listeners: ((e: PopStateLike) => void)[] = [];
  traversals: number[] = [];
  microtasks: (() => void)[] = [];
  history: {
    readonly state: unknown;
    pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
    go: (delta?: number) => void;
  };
  constructor() {
    const win = this;
    this.history = {
      get state() {
        return win.entries[win.index].state;
      },
      pushState: (data, _unused, url) => {
        win.entries = win.entries.slice(0, win.index + 1);
        win.entries.push({ state: data, url: url ? String(url) : win.entries[win.index].url });
        win.index += 1;
      },
      go: (delta = 0) => {
        win.traversals.push(delta);
      },
    };
  }
  addEventListener(_type: "popstate", fn: (e: PopStateLike) => void) {
    this.listeners.push(fn);
  }
  /** The user presses the back button. */
  back() {
    this.history.go(-1);
    this.settle();
  }
  /** Runs pending microtasks, then pending traversals (each fires popstate), until nothing is left. */
  settle() {
    while (this.microtasks.length > 0 || this.traversals.length > 0) {
      while (this.microtasks.length > 0) this.microtasks.shift()!();
      const delta = this.traversals.shift();
      if (delta === undefined) continue;
      const next = Math.max(0, Math.min(this.entries.length - 1, this.index + delta));
      if (next === this.index) continue;
      this.index = next;
      const state = this.entries[next].state;
      for (const fn of this.listeners) fn({ state });
    }
  }
  get length() {
    return this.entries.length;
  }
  get url() {
    return this.entries[this.index].url;
  }
}

function setup() {
  const win = new FakeWindow();
  const stack = createBackStack(win, { session: "s1", defer: (fn) => win.microtasks.push(fn) });
  return { win, stack };
}

describe("createBackStack", () => {
  it("pushes one entry on open, keeps the URL, and back closes the overlay", () => {
    const { win, stack } = setup();
    const close = jest.fn();
    stack.open(close);
    expect(win.length).toBe(2);
    expect(win.url).toBe("/tumbleweed/?x=1#top");
    expect((win.history.state as Record<string, unknown>)[BACK_TO_CLOSE_KEY]).toEqual({ session: "s1", depth: 1 });
    win.back();
    expect(close).toHaveBeenCalledTimes(1);
    expect(win.index).toBe(0);
    expect(stack.size()).toBe(0);
  });

  it("closing with the overlay's own button removes its entry without calling close", () => {
    const { win, stack } = setup();
    const close = jest.fn();
    const entry = stack.open(close);
    stack.release(entry);
    win.settle();
    expect(close).not.toHaveBeenCalled();
    expect(win.index).toBe(0);
    // the next back press leaves the app as usual (nothing of ours left on the stack)
    expect(stack.size()).toBe(0);
  });

  it("repeated open and close leaves no stray entries", () => {
    const { win, stack } = setup();
    for (let i = 0; i < 5; i++) {
      const entry = stack.open(jest.fn());
      win.settle();
      stack.release(entry);
      win.settle();
    }
    expect(win.index).toBe(0);
  });

  it("close then open in the same tick waits for the traversal before pushing", () => {
    const { win, stack } = setup();
    const a = stack.open(jest.fn());
    stack.release(a);
    const closeB = jest.fn();
    stack.open(closeB);
    win.settle();
    expect(win.index).toBe(1);
    expect(stack.size()).toBe(1);
    win.back();
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(win.index).toBe(0);
  });

  it("nested overlays close top first, one per back press", () => {
    const { win, stack } = setup();
    const closeA = jest.fn();
    const closeB = jest.fn();
    stack.open(closeA);
    stack.open(closeB);
    expect(win.index).toBe(2);
    win.back();
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();
    win.back();
    expect(closeA).toHaveBeenCalledTimes(1);
    expect(win.index).toBe(0);
  });

  it("a lower overlay closed first keeps its slot until the top one closes, then both go together", () => {
    const { win, stack } = setup();
    const a = stack.open(jest.fn());
    const closeB = jest.fn();
    const b = stack.open(closeB);
    stack.release(a);
    win.settle();
    expect(win.index).toBe(2);
    stack.release(b);
    win.settle();
    expect(closeB).not.toHaveBeenCalled();
    expect(win.index).toBe(0);
    expect(stack.size()).toBe(0);
  });

  it("both overlays closed in the same tick are removed in one traversal", () => {
    const { win, stack } = setup();
    const a = stack.open(jest.fn());
    const b = stack.open(jest.fn());
    stack.release(b);
    stack.release(a);
    win.settle();
    expect(win.index).toBe(0);
  });

  it("a back press with a lower overlay already closed still closes the open top one", () => {
    const { win, stack } = setup();
    const closeA = jest.fn();
    const a = stack.open(closeA);
    const closeB = jest.fn();
    stack.open(closeB);
    stack.release(a);
    win.back();
    expect(closeB).toHaveBeenCalledTimes(1);
    expect(closeA).not.toHaveBeenCalled();
  });

  it("an overlay closed by back is not removed a second time when its component reacts", () => {
    const { win, stack } = setup();
    let entry: ReturnType<typeof stack.open> | null = null;
    entry = stack.open(() => stack.release(entry!));
    win.back();
    win.settle();
    expect(win.index).toBe(0);
    expect(win.traversals).toEqual([]);
  });

  it("entries from another page load count as 'no overlay' (all close)", () => {
    const { win, stack } = setup();
    const close = jest.fn();
    stack.open(close);
    for (const fn of win.listeners) fn({ state: { [BACK_TO_CLOSE_KEY]: { session: "old", depth: 3 } } });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("does not traverse when history has moved off our entry (e.g. a hash link)", () => {
    const { win, stack } = setup();
    const close = jest.fn();
    const entry = stack.open(close);
    // `location.hash = ...` pushes an entry and fires popstate with a null state: the overlay closes...
    win.history.pushState(null, "", "/tumbleweed/#privacy_policy");
    for (const fn of win.listeners) fn({ state: null });
    expect(close).toHaveBeenCalledTimes(1);
    // ...and its component's release does not walk history back over the new entry
    stack.release(entry);
    win.settle();
    expect(win.index).toBe(2);
    expect(win.url).toBe("/tumbleweed/#privacy_policy");
  });

  it("merges with an existing history.state instead of replacing it", () => {
    const win = new FakeWindow();
    win.entries[0].state = { other: 1 };
    const stack = createBackStack(win, { session: "s1", defer: (fn) => win.microtasks.push(fn) });
    stack.open(jest.fn());
    expect(win.history.state).toEqual({ other: 1, [BACK_TO_CLOSE_KEY]: { session: "s1", depth: 1 } });
  });
});

describe("useBackToClose hook (source)", () => {
  const src = readFileSync(resolve(__dirname, "../useBackToClose.ts"), "utf8");

  it("is a no-op without a window (server-side / unit-test rendering)", () => {
    expect(src).toMatch(/typeof window === "undefined"/);
  });

  it("opens on isOpen and releases in the effect cleanup, using the latest close", () => {
    expect(src).toMatch(/if \(!isOpen \|\| !enabled\) return;/);
    expect(src).toMatch(/return \(\) => stack\.release\(entry\)/);
    expect(src).toMatch(/closeRef\.current = close/);
  });

  it("pushes the same URL (no url argument), so the base path and hash stay", () => {
    expect(src).toMatch(/win\.history\.pushState\(\{ \.\.\.base, \[BACK_TO_CLOSE_KEY\]: \{ session, depth: entry\.depth \} \}, ""\)/);
  });
});
