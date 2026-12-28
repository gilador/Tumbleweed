/**
 * App update: the notice flag, Refresh waiting for a pending save, no reload on the first
 * service-worker claim, hourly update checks, and a missing chunk showing the same notice.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { holdPersistence } from "../../stores/shiftStore";
import {
  TAKEOVER_TIMEOUT_MS,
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
  type RefreshEnv,
} from "../appUpdate";

type ChangeListener = Parameters<ControllerHost["addEventListener"]>[1];

function swHost(controller: unknown) {
  const listeners = new Set<ChangeListener>();
  const stopImmediatePropagation = jest.fn();
  return {
    controller,
    stopImmediatePropagation,
    addEventListener(_type: "controllerchange", listener: ChangeListener) {
      listeners.add(listener);
    },
    fire() {
      for (const listener of listeners) listener({ stopImmediatePropagation });
    },
  };
}

function refreshEnv(waiting: boolean) {
  return {
    updateSW: jest.fn(async () => undefined),
    isUpdateWaiting: async () => waiting,
    reload: jest.fn(),
  } satisfies RefreshEnv;
}

const saved: PendingSaveDeps = {
  isPersistenceHeld: () => false,
  whenPersistenceIdle: () => Promise.resolve(),
  whenRosterSavesSettled: () => Promise.resolve(),
};

beforeEach(() => {
  jest.useFakeTimers();
  __resetAppUpdateForTests();
});

afterEach(() => {
  jest.useRealTimers();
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
    const env = refreshEnv(true);
    const release = holdPersistence();
    let done = false;
    const pending = applyUpdate(env).then(() => {
      done = true;
    });
    await Promise.resolve();
    expect(done).toBe(false);
    expect(env.updateSW).not.toHaveBeenCalled();
    release();
    await pending;
    expect(env.updateSW).toHaveBeenCalledTimes(1);
    expect(env.updateSW).toHaveBeenCalledWith(true);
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
    const env = refreshEnv(true);
    const pending = applyUpdate(env, deps);
    await Promise.resolve();
    expect(env.updateSW).not.toHaveBeenCalled();
    finishIdle();
    await Promise.resolve();
    expect(env.updateSW).not.toHaveBeenCalled();
    releaseSave();
    await pending;
    expect(env.updateSW).toHaveBeenCalledWith(true);
  });

  it("reloads when no worker is waiting, as after a missing chunk", async () => {
    const env = refreshEnv(false);
    await applyUpdate(env, saved);
    await jest.advanceTimersByTimeAsync(0);
    expect(env.updateSW).not.toHaveBeenCalled();
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("reloads once when the new worker takes over a tab that had no controller", async () => {
    const env = refreshEnv(true);
    const sw = swHost(null);
    bindControllerChangeReload(sw, () => requestReloadAfterSave(env.reload, saved));
    await applyUpdate(env, saved);
    expect(env.reload).not.toHaveBeenCalled();
    sw.controller = {};
    sw.fire();
    await jest.advanceTimersByTimeAsync(TAKEOVER_TIMEOUT_MS);
    expect(env.reload).toHaveBeenCalledTimes(1);
  });

  it("reloads anyway when the new worker does not take over", async () => {
    const env = refreshEnv(true);
    await applyUpdate(env, saved);
    await jest.advanceTimersByTimeAsync(TAKEOVER_TIMEOUT_MS - 1);
    expect(env.reload).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(env.reload).toHaveBeenCalledTimes(1);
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
    // workbox listens too, and would reload without waiting for the save
    expect(sw.stopImmediatePropagation).toHaveBeenCalledTimes(1);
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
