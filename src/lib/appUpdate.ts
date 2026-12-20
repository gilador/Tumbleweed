/**
 * App updates (vite-plugin-pwa, registerType "prompt").
 *
 * The new worker waits until Refresh. Refresh waits for the pending local save, then tells that
 * worker to take over. clientsClaim makes every open tab fire controllerchange. A tab reloads only
 * when a controller was already there: the first install has none, and the COI bootstrap already
 * reloads once to gain isolation. Reloading again there loops or flashes.
 *
 * Prompt mode also reloads from workbox when a waiting worker takes control, and it does not wait
 * for a save. location.reload is gated so that reload (and the COI bootstrap's) waits too, once.
 */
import { isPersistenceHeld, whenPersistenceIdle } from "../stores/shiftStore";
import { whenRosterSavesSettled } from "./localStorageUtils";

export interface PendingSaveDeps {
  isPersistenceHeld(): boolean;
  whenPersistenceIdle(): Promise<void>;
  whenRosterSavesSettled(): Promise<void>;
}

let updateReady = false;
const listeners = new Set<() => void>();
let registeredUpdate: (reloadPage?: boolean) => Promise<void> = async () => {};
let reloadPage: () => void = () => {
  location.reload();
};
let reloadPending = false;
let started = false;
let gateInstalled = false;

export function isUpdateReady(): boolean {
  return updateReady;
}

export function subscribeUpdateReady(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function markUpdateReady(): void {
  if (updateReady) return;
  updateReady = true;
  for (const listener of listeners) listener();
}

function defaultPendingSaveDeps(): PendingSaveDeps {
  return { isPersistenceHeld, whenPersistenceIdle, whenRosterSavesSettled };
}

/** Waits out a persistence hold (its release flushes the save) and then the roster save queue. */
export async function waitForPendingLocalSave(deps: PendingSaveDeps = defaultPendingSaveDeps()): Promise<void> {
  for (;;) {
    if (deps.isPersistenceHeld()) {
      await deps.whenPersistenceIdle();
      continue;
    }
    await deps.whenRosterSavesSettled();
    if (deps.isPersistenceHeld()) continue;
    return;
  }
}

export async function applyUpdate(
  updateSW: (reloadPage?: boolean) => Promise<void> = registeredUpdate,
  deps?: PendingSaveDeps,
): Promise<void> {
  await waitForPendingLocalSave(deps);
  await updateSW(true);
}

export interface ControllerHost {
  controller: unknown;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

/**
 * Reloads only when a controller was already controlling this tab (an update took over).
 * The first claim — no previous controller — is not a reload.
 */
export function bindControllerChangeReload(sw: ControllerHost, reload: () => void): void {
  let hadController = sw.controller != null;
  sw.addEventListener("controllerchange", () => {
    const previous = hadController;
    hadController = sw.controller != null;
    if (!previous) return;
    reload();
  });
}

/** One reload, after the pending local save. Further calls while that is in flight do nothing. */
export function requestReloadAfterSave(reload: () => void = reloadPage, deps?: PendingSaveDeps): void {
  if (reloadPending) return;
  reloadPending = true;
  void waitForPendingLocalSave(deps).then(reload, reload);
}

/** So a reload the plugin (or the COI bootstrap) starts itself also waits for the pending save. */
export function installReloadGate(): void {
  if (gateInstalled || typeof Location === "undefined") return;
  const original = Location.prototype.reload;
  try {
    Object.defineProperty(Location.prototype, "reload", {
      configurable: true,
      writable: true,
      value() {
        requestReloadAfterSave();
      },
    });
  } catch {
    return;
  }
  reloadPage = () => {
    original.call(location);
  };
  gateInstalled = true;
}

export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export interface UpdateWatchEnv {
  addEventListener(type: "visibilitychange", listener: () => void): void;
  setInterval(fn: () => void, ms: number): unknown;
  visibilityState(): string;
  now(): number;
  intervalMs?: number;
}

function browserUpdateWatchEnv(): UpdateWatchEnv {
  return {
    addEventListener: (type, listener) => document.addEventListener(type, listener),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    visibilityState: () => document.visibilityState,
    now: () => Date.now(),
  };
}

/** Check when the page is shown again, and at most once an hour while it stays open. */
export function watchRegistrationUpdates(
  registration: { update(): Promise<unknown> | void },
  env: UpdateWatchEnv = browserUpdateWatchEnv(),
): void {
  let last = 0;
  const interval = env.intervalMs ?? UPDATE_CHECK_INTERVAL_MS;
  const ping = () => {
    last = env.now();
    void Promise.resolve(registration.update()).catch(() => undefined);
  };
  env.addEventListener("visibilitychange", () => {
    if (env.visibilityState() === "visible") ping();
  });
  env.setInterval(() => {
    if (env.now() - last < interval) return;
    ping();
  }, interval);
}

/** Vite would otherwise reload the page. Show the notice instead; do not reload. */
export function onVitePreloadError(event: { preventDefault(): void }): void {
  event.preventDefault();
  markUpdateReady();
}

/** A failed lazy import shows the update notice and renders `fallback` instead of an error screen. */
export async function withChunkLoadNotice<C>(
  load: () => Promise<{ default: C }>,
  fallback: C,
): Promise<{ default: C }> {
  try {
    return await load();
  } catch {
    markUpdateReady();
    return { default: fallback };
  }
}

export function startAppUpdate(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  installReloadGate();
  if ("serviceWorker" in navigator) {
    bindControllerChangeReload(navigator.serviceWorker, () => requestReloadAfterSave());
  }
  window.addEventListener("vite:preloadError", (event) => {
    onVitePreloadError(event);
  });
  void import("virtual:pwa-register")
    .then(({ registerSW }) => {
      registeredUpdate = registerSW({
        onNeedRefresh() {
          markUpdateReady();
        },
        onRegisteredSW(_swScriptUrl, registration) {
          if (registration) watchRegistrationUpdates(registration);
        },
      });
    })
    .catch(() => undefined);
}

/** Tests only. */
export function __resetAppUpdateForTests(): void {
  updateReady = false;
  listeners.clear();
  reloadPending = false;
}
