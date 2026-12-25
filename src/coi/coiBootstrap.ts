/**
 * First-visit step of cross-origin isolation (VITE_COI=1 builds only; see coiServiceWorker.ts). On
 * the first load no service worker controls the page yet, so its document came without the
 * isolation headers. Once the worker takes control (skipWaiting + clientsClaim), one reload fetches
 * the page through it, isolated. A sessionStorage mark allows one attempt per tab session: when the
 * reload does not help (e.g. a browser without COEP credentialless), nothing more happens.
 *
 * vite.config.ts compiles this file on its own and inlines it into index.html, so it runs before the
 * app and must stay self-contained (no imports).
 */

export const COI_RELOAD_KEY = "tw-coi-reload";

export type CoiPlan = "isolated" | "unsupported" | "already-tried" | "wait";

export function coiPlan(s: { isolated: boolean; serviceWorker: boolean; attempted: boolean }): CoiPlan {
  if (s.isolated) return "isolated";
  if (!s.serviceWorker) return "unsupported";
  if (s.attempted) return "already-tried";
  return "wait";
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface ServiceWorkerContainerLike {
  controller: unknown;
  ready: Promise<unknown>;
  addEventListener(type: "controllerchange", listener: () => void): void;
}

export interface CoiEnv {
  isolated: boolean;
  serviceWorker: ServiceWorkerContainerLike | undefined;
  storage: StorageLike | undefined;
  reload(): void;
}

function browserEnv(): CoiEnv {
  // The demo (src/lib/demoMode.ts) leaves the real storage alone. Without storage there is no reload either,
  // which would drop the visitor's edits; the demo has no model that needs the isolation.
  const demo = window.self !== window.top || new URLSearchParams(location.search).get("demo") === "1";
  let storage: StorageLike | undefined;
  try {
    storage = demo ? undefined : window.sessionStorage;
  } catch {
    storage = undefined;
  }
  return {
    isolated: self.crossOriginIsolated === true,
    serviceWorker: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
    storage,
    reload: () => location.reload(),
  };
}

/** Returns the plan taken (for tests); never throws. */
export function startCoiBootstrap(env: CoiEnv = browserEnv()): CoiPlan {
  const read = (): boolean => {
    try {
      return env.storage?.getItem(COI_RELOAD_KEY) === "1";
    } catch {
      return true; // no readable guard: never reload, so there can be no loop
    }
  };
  const plan = coiPlan({ isolated: env.isolated, serviceWorker: !!env.serviceWorker, attempted: !env.storage || read() });
  if (plan === "isolated") {
    // isolated now: a later loss of isolation in this tab may try again
    try {
      env.storage?.removeItem(COI_RELOAD_KEY);
    } catch {
      /* ignore */
    }
    return plan;
  }
  if (plan !== "wait" || !env.serviceWorker) return plan;
  const sw = env.serviceWorker;
  let done = false;
  const reloadOnce = () => {
    if (done || env.isolated) return;
    done = true;
    try {
      env.storage!.setItem(COI_RELOAD_KEY, "1");
    } catch {
      return; // the guard cannot be kept: do not reload
    }
    env.reload();
  };
  // a worker took control (first install, or an update replacing a worker without the headers)
  sw.addEventListener("controllerchange", reloadOnce);
  // a worker is active but does not control this page (e.g. a hard reload bypassed it)
  sw.ready.then(
    () => {
      if (!sw.controller) reloadOnce();
    },
    () => undefined,
  );
  return plan;
}
