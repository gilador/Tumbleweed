/**
 * Loads the Google Identity Services script once and gives its `google.accounts.oauth2` namespace,
 * or null when it cannot be loaded (blocked, offline): never throws.
 *
 * One shared promise for every caller: React's StrictMode runs effects twice in development, and the
 * old loader resolved the second call at once because the script tag already existed, before the
 * script had run, so `google.accounts...` threw "google is not defined". Here a caller always waits
 * for the script's load event AND checks that the global exists.
 */
export const GIS_SCRIPT_ID = "gis-script";
export const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

/** The part of the GIS API the app uses (typed loosely: the namespace is declared in auth.tsx). */
export type GisOAuth2 = {
  initTokenClient: (config: never) => unknown;
  revoke: (token: string, callback: () => void) => void;
};

interface GisEnv {
  document: Pick<Document, "getElementById" | "createElement" | "head">;
  window: { google?: { accounts?: { oauth2?: GisOAuth2 } } };
  warn: (message: string) => void;
}

const defaultEnv = (): GisEnv => ({
  document,
  window: window as unknown as GisEnv["window"],
  warn: (m) => console.warn(m),
});

let shared: Promise<GisOAuth2 | null> | null = null;

/** The GIS oauth2 namespace once loaded, else null (a warning is logged). */
export function loadGis(env: GisEnv = defaultEnv()): Promise<GisOAuth2 | null> {
  if (shared) return shared;
  const attempt = new Promise<GisOAuth2 | null>((resolve) => {
    const ready = () => env.window.google?.accounts?.oauth2 ?? null;
    if (ready()) return resolve(ready());
    const fail = (why: string) => {
      env.warn(`Google Identity Services could not be loaded (${why}): Google sign-in is unavailable.`);
      resolve(null);
    };
    let script = env.document.getElementById(GIS_SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = env.document.createElement("script") as HTMLScriptElement;
      script.id = GIS_SCRIPT_ID;
      script.src = GIS_SCRIPT_SRC;
      script.async = true;
      env.document.head.appendChild(script);
    }
    script.addEventListener("load", () => {
      const api = ready();
      if (api) resolve(api);
      else fail("loaded without its API");
    });
    const tag = script;
    script.addEventListener("error", () => {
      // The failed tag goes, so a later retry adds a fresh one.
      tag.remove?.();
      fail("script blocked or offline");
    });
  });
  shared = attempt;
  // A failed load may be retried later (e.g. back online): the next call tries again.
  void attempt.then((api) => {
    if (!api && shared === attempt) shared = null;
  });
  return attempt;
}

/** Tests only. */
export function __resetGisLoaderForTests(): void {
  shared = null;
}
