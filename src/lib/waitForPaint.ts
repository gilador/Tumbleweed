/**
 * Resolves after the browser has painted the current state.
 *
 * The solver runs on the main thread and blocks it for as long as it works. Setting a "loading"
 * state and starting the solver in the same tick means the spinner is never drawn. Awaiting this
 * between the two lets the loading state reach the screen first.
 *
 * Two animation frames: the first runs before the next paint, the second after it. The timeout
 * covers a hidden tab, where animation frames do not fire.
 */
export function waitForPaint(timeoutMs = 120): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => requestAnimationFrame(finish));
    }
    setTimeout(finish, timeoutMs);
  });
}
