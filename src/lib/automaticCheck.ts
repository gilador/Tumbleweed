/** One return to a tab is several events (visibilitychange, focus): those this close to a check belong to it. */
const SAME_RETURN_MS = 3000;

/**
 * A check that events start: at most one per `intervalMs`. An event inside that time leaves one check for its end,
 * run only when the tab is visible then. `run` answers false when it did not check, which starts no waiting time.
 */
export function automaticCheck(run: () => boolean, intervalMs: number, isVisible: () => boolean) {
  let last: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const start = () => {
    clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    if (run()) last = now;
  };

  return {
    request() {
      const since = last === null ? intervalMs : Date.now() - last;
      // (negative: the computer's clock was set back)
      if (since >= intervalMs || since < 0) return start();
      if (since < SAME_RETURN_MS || timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (isVisible()) start();
      }, intervalMs - since);
    },
    /** A check that something else starts now, at once. */
    now: start,
    cancel() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
