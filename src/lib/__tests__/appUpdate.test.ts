/**
 * App update: the notice flag, Refresh waiting for a pending save, no reload on the first
 * service-worker claim, hourly update checks, and a missing chunk showing the same notice.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { holdPersistence } from "../../stores/shiftStore";
import {
  UPDATE_CHECK_INTERVAL_MS,
  __resetAppUpdateForTests,
  applyUpdate,
  bindControllerChangeReload,
  isUpdateReady,
  markUpdateReady,
  onVitePreloadError,
  requestReloadAfterSave,
  subscribeUpdateReady,
  watchRegistrationUpdates,
  withChunkLoadNotice,
  type ControllerHost,
  type PendingSaveDeps,
} from "../appUpdate";

function swHost(controller: unknown): ControllerHost & { controller: unknown; fire(): void } {
  const listeners = new Set<() => void>();
  return {
    controller,
    addEventListener(_type, listener) {
      listeners.add(listener);
    },
    fire() {
      for (const listener of listeners) listener();
    },
  };
}

beforeEach(() => {
  __resetAppUpdateForTests();
});

describe("update ready", () => {
  it("sets the notice once", () => {
    const seen: boolean[] = [];
    const stop = subscribeUpdateReady(() => seen.push(isUpdateReady()));
    expect(isUpdateReady()).toBe(false);
    markUpdateReady();
    markUpdateReady();
    expect(isUpdateReady()).toBe(true);
    expect(seen).toEqual([true]);
    stop();
    markUpdateReady();
    expect(seen).toEqual([true]);
  });
});

describe("applyUpdate", () => {
  it("waits for a held save to be released before activating the new worker", async () => {
    const update = jest.fn(async () => undefined);
    const release = holdPersistence();
    let done = false;
    const pending = applyUpdate(update).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(update).not.toHaveBeenCalled();
    release();
    await pending;
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(true);
  });

  it("waits for the roster save queue, including a save flushed when a hold ends", async () => {
    let held = true;
    let queued = false;
    let finishIdle: () => void = () => {};
    let releaseSave: () => void = () => {};
    const save = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const deps: PendingSaveDeps = {
      isPersistenceHeld: () => held,
      whenPersistenceIdle: () =>
        new Promise((resolve) => {
          finishIdle = () => {
            held = false;
            queued = true;
            resolve();
          };
        }),
      whenRosterSavesSettled: () => (queued ? save : Promise.resolve()),
    };
    const update = jest.fn(async () => undefined);
    const pending = applyUpdate(update, deps);
    await Promise.resolve();
    expect(update).not.toHaveBeenCalled();
    finishIdle();
    await Promise.resolve();
    expect(update).not.toHaveBeenCalled();
    releaseSave();
    await pending;
    expect(update).toHaveBeenCalledWith(true);
  });
});

describe("controllerchange", () => {
  it("does not reload when the first controller claims", () => {
    const sw = swHost(null);
    const reload = jest.fn();
    bindControllerChangeReload(sw, reload);
    sw.controller = {};
    sw.fire();
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads when a controller was already there", () => {
    const sw = swHost({});
    const reload = jest.fn();
    bindControllerChangeReload(sw, reload);
    sw.controller = { next: true };
    sw.fire();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads an update once, after the pending save", async () => {
    let releaseSave: () => void = () => {};
    const save = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const reload = jest.fn();
    const deps: PendingSaveDeps = {
      isPersistenceHeld: () => false,
      whenPersistenceIdle: () => Promise.resolve(),
      whenRosterSavesSettled: () => save,
    };
    requestReloadAfterSave(reload, deps);
    requestReloadAfterSave(reload, deps);
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    releaseSave();
    await save;
    await Promise.resolve();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("update checks", () => {
  it("checks when the page becomes visible, and at most once an hour while it stays open", () => {
    let now = 0;
    let state = "visible";
    const update = jest.fn(async () => undefined);
    let onVisible: () => void = () => {};
    let onHour: () => void = () => {};
    watchRegistrationUpdates(
      { update },
      {
        addEventListener(_type, listener) {
          onVisible = listener;
        },
        setInterval(fn) {
          onHour = fn;
          return 0;
        },
        visibilityState: () => state,
        now: () => now,
        intervalMs: UPDATE_CHECK_INTERVAL_MS,
      },
    );

    state = "hidden";
    onVisible();
    expect(update).not.toHaveBeenCalled();

    now = UPDATE_CHECK_INTERVAL_MS;
    onHour();
    onHour();
    expect(update).toHaveBeenCalledTimes(1);

    state = "visible";
    onVisible();
    expect(update).toHaveBeenCalledTimes(2);

    onHour();
    expect(update).toHaveBeenCalledTimes(2);

    now += UPDATE_CHECK_INTERVAL_MS;
    onHour();
    expect(update).toHaveBeenCalledTimes(3);
  });
});

describe("missing chunk", () => {
  it("vite:preloadError shows the notice and does not reload", () => {
    const preventDefault = jest.fn();
    onVitePreloadError({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(isUpdateReady()).toBe(true);
  });

  it("a failed ChatPanel chunk shows the notice instead of rejecting", async () => {
    const fallback = function Fallback() {
      return null;
    };
    const loaded = await withChunkLoadNotice(async () => {
      throw new Error("chunk");
    }, fallback);
    expect(isUpdateReady()).toBe(true);
    expect(loaded.default).toBe(fallback);
  });

  it("a loaded chunk does not show the notice", async () => {
    const panel = function Panel() {
      return null;
    };
    const loaded = await withChunkLoadNotice(async () => ({ default: panel }), function Fallback() {
      return null;
    });
    expect(isUpdateReady()).toBe(false);
    expect(loaded.default).toBe(panel);
  });
});

describe("notice", () => {
  it("refreshes through applyUpdate and does not reload by itself", () => {
    const notice = readFileSync(resolve(__dirname, "../../components/AppUpdateNotice.tsx"), "utf8");
    const manager = readFileSync(resolve(__dirname, "../../components/ShiftManager.tsx"), "utf8");
    const shell = readFileSync(resolve(__dirname, "../../components/mobile/MobileShell.tsx"), "utf8");
    const pinned = readFileSync(resolve(__dirname, "../../components/usePinnedNotices.tsx"), "utf8");
    expect(notice).toContain("applyUpdate()");
    expect(notice).not.toContain("location.reload");
    expect(notice).not.toContain("setInterval");
    expect(manager).toContain("pinned={pinnedNotices}");
    expect(shell).toContain("pinned={pinnedNotices}");
    expect(pinned).toContain("{updateNotice}");
  });
});
