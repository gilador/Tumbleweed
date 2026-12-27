/**
 * When the model's memory (about 2 GB) is freed: the assistant unused for a while, or the app hidden.
 * Only the rules are here. The engine frees and loads; the chat wakes it.
 */
import { isHandheld } from "./device";
import type { FreeTextEngine } from "./engineTypes";

export const IDLE_MS = 120_000;
/** Short enough to help, long enough for a look at another tab. */
export const HIDDEN_DESKTOP_MS = 30_000;

export interface MemoryEnv {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  hidden(): boolean;
  onVisibilityChange(listener: () => void): () => void;
  handheld(): boolean;
}

export interface ModelMemory {
  /** The person did something in the assistant. */
  used(): void;
  /** A command is being handled. */
  setBusy(busy: boolean): void;
  stop(): void;
}

function onVisibilityChange(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

const browserMemoryEnv = (): MemoryEnv => ({
  now: () => Date.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id as number),
  hidden: () => document.visibilityState === "hidden",
  onVisibilityChange,
  handheld: () => isHandheld(),
});

export function watchModelMemory(
  engine: Pick<FreeTextEngine, "status" | "subscribe" | "release">,
  env: MemoryEnv = browserMemoryEnv(),
): ModelMemory {
  let lastUse = env.now();
  let hiddenSince: number | null = null;
  let busy = false;
  let phase = engine.status().phase;
  let timer: unknown = null;

  const check = () => {
    if (timer !== null) env.clearTimeout(timer);
    timer = null;
    // read each time: a page is not always told that it was shown again
    hiddenSince = env.hidden() ? (hiddenSince ?? env.now()) : null;
    if (phase !== "ready" && phase !== "starting") return;
    // a hidden phone page can be paused or closed without notice, so no timer and no waiting for a command
    if (hiddenSince !== null && env.handheld()) {
      void engine.release();
      return;
    }
    if (busy || phase === "starting") return;
    const due = Math.min(lastUse + IDLE_MS, hiddenSince === null ? Infinity : hiddenSince + HIDDEN_DESKTOP_MS);
    const left = due - env.now();
    if (left <= 0) void engine.release();
    else timer = env.setTimeout(check, left);
  };

  const used = () => {
    lastUse = env.now();
    check();
  };

  const unsubscribe = engine.subscribe((status) => {
    if (status.phase === phase) return;
    phase = status.phase;
    if (phase === "ready") used();
    else check();
  });
  const stopWatching = env.onVisibilityChange(check);
  check();

  return {
    used,
    setBusy(next) {
      if (busy === next) return;
      busy = next;
      used();
    },
    stop() {
      unsubscribe();
      stopWatching();
      if (timer !== null) env.clearTimeout(timer);
      timer = null;
    },
  };
}

/** Resolves once the page is shown; at once when it is. */
export function whenVisible(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") return Promise.resolve();
  return new Promise((resolve) => {
    const stop = onVisibilityChange(() => {
      if (document.visibilityState === "hidden") return;
      stop();
      resolve();
    });
  });
}
