/**
 * App updates (vite-plugin-pwa, registerType "prompt").
 *
 * The new worker waits until Refresh. Refresh waits for the pending local save, then tells that
 * worker to take over. clientsClaim makes every open tab fire controllerchange. A tab reloads only
 * when a controller was already there: the first install has none, and the COI bootstrap already
 * reloads once to gain isolation. Reloading again there loops or flashes.
 *
 * Refresh always ends in a reload: also when no worker is waiting (a missing chunk shows the same
 * notice), when this tab had no controller, and when the new worker does not take over in time.
 *
 * Prompt mode also reloads from workbox when a waiting worker takes control, and it does not wait
 * for a save. location.reload cannot be replaced in a browser, so the controllerchange listener here,
 * which is added first, keeps the event from workbox and reloads after the save itself.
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
let refreshRequested = false;
let reloadPending = false;
let started = false;

function reloadPage(): void {
  location.reload();
}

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

export const TAKEOVER_TIMEOUT_MS = 3000;

export interface RefreshEnv {
  updateSW(reloadPage?: boolean): Promise<void>;
  isUpdateWaiting(): Promise<boolean>;
  reload(): void;
}

function browserRefreshEnv(): RefreshEnv {
  return {
    updateSW: registeredUpdate,
    isUpdateWaiting: async () =>
      "serviceWorker" in navigator && (await navigator.serviceWorker.getRegistration())?.waiting != null,
    reload: reloadPage,
  };
}

export async function applyUpdate(env: RefreshEnv = browserRefreshEnv(), deps?: PendingSaveDeps): Promise<void> {
  await waitForPendingLocalSave(deps);
  if (!(await env.isUpdateWaiting().catch(() => false))) {
    requestReloadAfterSave(env.reload, deps);
    return;
  }
  refreshRequested = true;
  setTimeout(() => requestReloadAfterSave(env.reload, deps), TAKEOVER_TIMEOUT_MS);
  await env.updateSW(true);
}

export interface ControllerHost {
  controller: unknown;
  addEventListener(
    type: "controllerchange",
    listener: (event: Pick<Event, "stopImmediatePropagation">) => void,
  ): void;
}

/**
 * Reloads when an update took over: a controller was already controlling this tab, or Refresh was
 * pressed in it. Any other first claim is not a reload.
 */
export function bindControllerChangeReload(sw: ControllerHost, reload: () => void): void {
  let hadController = sw.controller != null;
  sw.addEventListener("controllerchange", (event) => {
    const previous = hadController;
    hadController = sw.controller != null;
    if (!previous && !refreshRequested) return;
    event.stopImmediatePropagation();
    reload();
  });
}

/** One reload, after the pending local save. Further calls while that is in flight do nothing. */
export function requestReloadAfterSave(reload: () => void = reloadPage, deps?: PendingSaveDeps): void {
  if (reloadPending) return;
  reloadPending = true;
  void waitForPendingLocalSave(deps).then(reload, reload);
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
  refreshRequested = false;
  reloadPending = false;
}
