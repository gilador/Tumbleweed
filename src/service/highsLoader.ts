/**
 * The HiGHS solver (WebAssembly), bundled with the app: the loader comes from the `highs` package
 * and the wasm file is served from the app's own origin and base path, never a CDN.
 */
import highsLoader, { type Highs } from "highs";
import highsWasmUrl from "highs/runtime?url";

let highsPromise: Promise<Highs> | null = null;

/** One shared instance. A failed load is not cached, so the next call retries. */
export function getHighs(): Promise<Highs> {
  if (!highsPromise) {
    const attempt = highsLoader({
      locateFile: (file: string) =>
        file.endsWith(".wasm") ? new URL(highsWasmUrl, self.location.href).href : file,
    });
    highsPromise = attempt;
    attempt.catch(() => {
      if (highsPromise === attempt) highsPromise = null;
    });
  }
  return highsPromise;
}

/** Drops the cached instance (an Emscripten instance is unusable after an abort). */
export function resetHighs(): void {
  highsPromise = null;
}
