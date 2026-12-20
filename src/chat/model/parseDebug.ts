/**
 * A tiny observable for the `?diag=1` panel: the state of the last model call. `trackedParse` wraps
 * `engine.parse` (same arguments, same result, same rejection) and records it here. No timers.
 */
import type { Fixture } from "./contractTypes";
import type { FreeTextEngine, ParseResult } from "./engineTypes";

export type LastParse =
  | { state: "idle" }
  | { state: "running"; startedAt: number }
  | { state: "done"; result: Pick<ParseResult, "ms" | "promptTokens" | "cachedTokens" | "outputTokens" | "finishReason"> }
  | { state: "failed"; error: string };

let current: LastParse = { state: "idle" };
const listeners = new Set<() => void>();

const set = (next: LastParse) => {
  current = next;
  listeners.forEach((l) => l());
};

export const getLastParse = (): LastParse => current;

export function subscribeLastParse(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests. */
export function resetLastParse(next: LastParse = { state: "idle" }) {
  set(next);
}

export async function trackedParse(engine: FreeTextEngine, fixture: Fixture, command: string): Promise<ParseResult> {
  set({ state: "running", startedAt: Date.now() });
  try {
    const result = await engine.parse(fixture, command);
    const { ms, promptTokens, cachedTokens, outputTokens, finishReason } = result;
    set({ state: "done", result: { ms, promptTokens, cachedTokens, outputTokens, finishReason } });
    return result;
  } catch (e) {
    set({ state: "failed", error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}
