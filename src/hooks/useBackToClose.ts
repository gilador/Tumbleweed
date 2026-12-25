import { useEffect, useRef } from "react";
import { isFramed } from "../lib/demoMode";

/**
 * Lets the phone's back button (Android back, the browser back gesture) close the top overlay instead of
 * leaving the app.
 *
 * When an overlay opens, one history entry is pushed (same URL, so the /app/ base path, the query
 * and the hash are untouched; only `history.state` carries a marker). Pressing back pops that entry and the
 * overlay's `close` runs. When the overlay is closed by its own button instead, its entry is removed again
 * with a programmatic `history.go(-n)`, and the popstate that follows is ignored, so nothing else closes.
 *
 * Nested overlays form a stack: back closes the top one first. An overlay below the top that closes on its
 * own keeps its slot until the ones above it close; then all those slots are removed in one traversal, so
 * repeated opening and closing leaves no stray entries. Opening an overlay while a programmatic traversal is
 * still on its way waits for it (a pushState issued before the traversal lands would be undone by it).
 *
 * Without a window (server-side or unit-test rendering) the hook does nothing. Nor inside a frame, whose
 * history entries are the hosting page's: its Back button must not walk through the app's overlays.
 */

export const BACK_TO_CLOSE_KEY = "__backToClose";

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  go(delta?: number): void;
}

export interface PopStateLike {
  state: unknown;
}

export interface WindowLike {
  history: HistoryLike;
  addEventListener(type: "popstate", listener: (e: PopStateLike) => void): void;
}

export interface BackEntry {
  depth: number;
  live: boolean;
  close: () => void;
}

export interface BackStack {
  /** An overlay opened: push its history entry (or queue it while a programmatic traversal is pending). */
  open(close: () => void): BackEntry;
  /** The overlay closed (its own button, or it unmounted): remove its history entry if it still has one. */
  release(entry: BackEntry): void;
  /** For tests: how many overlays currently own a history slot (open or waiting to be removed). */
  size(): number;
}

/** A programmatic traversal whose popstate never arrives is given up after this long. */
const STUCK_TRAVERSAL_MS = 1500;

export function createBackStack(
  win: WindowLike,
  options: { session?: string; now?: () => number; defer?: (fn: () => void) => void } = {}
): BackStack {
  const session = options.session ?? Math.random().toString(36).slice(2);
  const now = options.now ?? (() => Date.now());
  const defer = options.defer ?? ((fn: () => void) => queueMicrotask(fn));

  const stack: BackEntry[] = []; // entries that own a history slot, bottom first (live or waiting to be removed)
  let waiting: BackEntry[] = []; // opened while a traversal was pending; pushed once it lands
  let currentDepth = 0; // which of our slots history is on (0 = not on one of ours)
  let skips = 0; // programmatic traversals whose popstate must be ignored
  let skipStartedAt = 0;
  let pendingBack = 0; // slots to remove in the next coalesced traversal
  let listening = false;

  const depthOf = (state: unknown): number => {
    if (state === null || typeof state !== "object") return 0;
    const mark = (state as Record<string, unknown>)[BACK_TO_CLOSE_KEY] as
      | { session?: unknown; depth?: unknown }
      | undefined;
    if (!mark || mark.session !== session || typeof mark.depth !== "number") return 0;
    return mark.depth;
  };

  const busy = () => skips > 0 || pendingBack > 0;

  const push = (entry: BackEntry) => {
    entry.depth = stack.length + 1;
    stack.push(entry);
    const current = win.history.state;
    const base = current !== null && typeof current === "object" ? (current as Record<string, unknown>) : {};
    win.history.pushState({ ...base, [BACK_TO_CLOSE_KEY]: { session, depth: entry.depth } }, "");
    currentDepth = entry.depth;
  };

  const flushWaiting = () => {
    const queue = waiting;
    waiting = [];
    for (const entry of queue) if (entry.live) push(entry);
  };

  const flushBack = () => {
    const n = pendingBack;
    pendingBack = 0;
    if (n <= 0) {
      flushWaiting();
      return;
    }
    skips += 1;
    skipStartedAt = now();
    win.history.go(-n);
  };

  const onPopState = (e: PopStateLike) => {
    if (skips > 0) {
      skips -= 1;
      currentDepth = depthOf(e.state);
      if (!busy()) flushWaiting();
      return;
    }
    // The user went back (or forward / to another entry): close every overlay above the entry now shown.
    const target = depthOf(e.state);
    currentDepth = target;
    const toClose: BackEntry[] = [];
    while (stack.length > 0 && stack[stack.length - 1].depth > target) {
      const entry = stack.pop()!;
      if (entry.live) toClose.push(entry);
    }
    for (const entry of toClose) {
      entry.live = false;
      entry.close();
    }
  };

  const ensureListening = () => {
    if (listening) return;
    listening = true;
    win.addEventListener("popstate", onPopState);
  };

  return {
    open(close) {
      ensureListening();
      if (skips > 0 && now() - skipStartedAt > STUCK_TRAVERSAL_MS) skips = 0;
      const entry: BackEntry = { depth: 0, live: true, close };
      if (busy()) waiting.push(entry);
      else push(entry);
      return entry;
    },

    release(entry) {
      if (!entry.live) return; // already closed by back
      entry.live = false;
      const queued = waiting.indexOf(entry);
      if (queued !== -1) {
        waiting.splice(queued, 1);
        return;
      }
      if (stack[stack.length - 1] !== entry) return; // below the top: its slot goes when the top ones close
      // The top closed: drop it and any closed entries right below it, then remove their slots together.
      let removed = 0;
      while (stack.length > 0 && !stack[stack.length - 1].live) {
        stack.pop();
        removed += 1;
      }
      if (currentDepth !== entry.depth) return; // history is not on our slot (e.g. a hash link moved it)
      currentDepth -= removed;
      const first = pendingBack === 0;
      pendingBack += removed;
      if (first) defer(flushBack);
    },

    size() {
      return stack.length;
    },
  };
}

let sharedStack: BackStack | null = null;

function getSharedStack(): BackStack | null {
  if (isFramed) return null;
  if (typeof window === "undefined" || typeof window.history?.pushState !== "function") return null;
  if (sharedStack === null) sharedStack = createBackStack(window as unknown as WindowLike);
  return sharedStack;
}

/**
 * While `isOpen` is true, the back button runs `close` instead of leaving the page.
 * `enabled` lets shared components (also used by the desktop layout) opt in only in the phone shell.
 */
export function useBackToClose(isOpen: boolean, close: () => void, enabled = true): void {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!isOpen || !enabled) return;
    const stack = getSharedStack();
    if (stack === null) return;
    const entry = stack.open(() => closeRef.current());
    return () => stack.release(entry);
  }, [isOpen, enabled]);
}
