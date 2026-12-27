/**
 * A device without enough memory closes the page while the model loads, and nothing can catch that. So a mark
 * is stored while it loads: a page that finds one at its start knows that the last one ended there.
 * A hidden page has no mark, because a system may close it at any time, and one that is left hides first.
 */
const LOADING_KEY = "tumbleweed.freeTextModelLoading";

export interface CrashEnv {
  storage(): Pick<Storage, "getItem" | "setItem" | "removeItem">;
  hidden(): boolean;
  /** Tells whether the page is hidden now; returns the function that stops it. */
  onHiddenChange(listener: (hidden: boolean) => void): () => void;
}

const browserCrashEnv: CrashEnv = {
  storage: () => localStorage,
  hidden: () => document.visibilityState === "hidden",
  onHiddenChange(listener) {
    const stop = new AbortController();
    const { signal } = stop;
    const tell = () => listener(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", tell, { signal });
    // not every Safari says that a page being closed is hidden
    window.addEventListener("pagehide", () => listener(true), { signal });
    window.addEventListener("pageshow", tell, { signal });
    return () => stop.abort();
  },
};

/** Whether the last page to load the model was closed by that. */
export function crashedWhileLoading(env: CrashEnv = browserCrashEnv): boolean {
  try {
    return env.storage().getItem(LOADING_KEY) !== null;
  } catch {
    return false;
  }
}

/** Returns the function to call when a load begins (true) and when it ended, well or not (false). */
export function watchForCrash(env: CrashEnv = browserCrashEnv): (loading: boolean) => void {
  let stop: (() => void) | null = null;
  const mark = (on: boolean) => {
    try {
      if (on) env.storage().setItem(LOADING_KEY, "1");
      else env.storage().removeItem(LOADING_KEY);
    } catch {
      // private mode: a crash is not noticed
    }
  };
  return (loading) => {
    if (loading === (stop !== null)) return;
    if (loading) {
      stop = env.onHiddenChange((hidden) => mark(!hidden));
      mark(!env.hidden());
    } else {
      stop?.();
      stop = null;
      mark(false);
    }
  };
}
