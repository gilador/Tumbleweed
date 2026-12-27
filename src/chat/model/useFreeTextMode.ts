/**
 * The panel's "Rules / Model" choice. Only available when a model URL is configured; the choice is
 * kept in localStorage (default Rules). Choosing Model creates the engine once (the engine and the
 * config are loaded with dynamic imports, so nothing here pulls `import.meta` or the model runtime
 * into the Jest suites or the main bundle) and gets the model's file ready; with no model on the device
 * yet, the engine stops at "needsConsent" and downloads nothing until agreeToDownload(). The model is
 * loaded into memory only once the person uses the assistant (touch), and unloaded by modelMemory.ts.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { EngineStatus, FreeTextEngine } from "./engineTypes";
import { watchModelMemory, type ModelMemory } from "./modelMemory";

export type ReadingMode = "rules" | "model";

const STORAGE_KEY = "chat.readingMode";

function storedMode(): ReadingMode {
  try {
    return globalThis.localStorage?.getItem(STORAGE_KEY) === "model" ? "model" : "rules";
  } catch {
    return "rules";
  }
}

export interface FreeTextMode {
  /** True when a model URL is configured (the switch is shown). */
  available: boolean;
  /** The model address in use (the release URL or a developer override), null until known. */
  modelUrl?: string | null;
  /** The effective mode: "rules" when no model is configured; a chosen "model" holds while its address is not known yet. */
  mode: ReadingMode;
  setMode(mode: ReadingMode): void;
  /** The engine, once created (Model chosen at least once). */
  engine: FreeTextEngine | null;
  status: EngineStatus;
  /** Loads again after an error, a crash or a skipped update. Does not override data saver. */
  retry(): void;
  /** Ignores data saver for this load only. */
  downloadAnyway(): void;
  /** Agrees to the first download and starts it. */
  agreeToDownload(): void;
  /** The person uses the assistant: wakes an unloaded model, and keeps a loaded one. */
  touch(): void;
  /** A command is being handled. */
  setBusy(busy: boolean): void;
}

/**
 * `force` (layout prototype): overrides the stored choice without changing it, e.g. "model" makes
 * the panel use the model whenever one is configured and the rules otherwise.
 */
export function useFreeTextMode(force?: ReadingMode): FreeTextMode {
  /** undefined until the config is read; null when no model is configured. */
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [stored, setChosen] = useState<ReadingMode>(storedMode);
  const chosen = force ?? stored;
  const [engine, setEngine] = useState<FreeTextEngine | null>(null);
  const [status, setStatus] = useState<EngineStatus>({ phase: "idle" });
  const creating = useRef(false);
  /** Used before the engine existed. */
  const touched = useRef(false);
  const memory = useRef<ModelMemory | null>(null);
  /** Bumped by Retry when the engine module itself failed to load. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    import("./config")
      .then((m) => live && setUrl(m.freeTextModelUrl()))
      .catch(() => live && setUrl(null));
    return () => {
      live = false;
    };
  }, []);

  const mode: ReadingMode = url !== null && chosen === "model" ? "model" : "rules";

  // the engine is created the first time Model is in effect, and kept across switches
  useEffect(() => {
    if (mode !== "model" || !url || engine || creating.current) return;
    creating.current = true;
    import("./engine")
      .then((m) => {
        const e = m.createFreeTextEngine({ modelUrl: url });
        setEngine(e);
        setStatus(e.status());
        void (touched.current && e.status().phase !== "crashed" ? e.load() : e.prepare()).catch(() => undefined);
        // dev server only: the console hook gets this engine (importing the hook module creates an
        // engine object of its own, which is never loaded and is replaced here)
        void import("./config")
          .then((c) => (c.isDevBuild() ? import("./engineDevHook").then((h) => void h.installFreeTextDevHook(e)) : undefined))
          .catch(() => undefined);
      })
      .catch((err: unknown) => {
        creating.current = false;
        setStatus({ phase: "error", message: err instanceof Error ? err.message : String(err) });
      });
  }, [mode, url, engine, attempt]);

  useEffect(() => {
    if (!engine) return;
    setStatus(engine.status());
    return engine.subscribe(setStatus);
  }, [engine]);

  useEffect(() => {
    if (!engine) return;
    const watch = watchModelMemory(engine);
    memory.current = watch;
    return () => {
      watch.stop();
      memory.current = null;
    };
  }, [engine]);

  // the panel going away for good releases the model
  useEffect(() => () => void engine?.dispose().catch(() => undefined), [engine]);

  const setMode = useCallback((next: ReadingMode) => {
    setChosen(next);
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, next);
    } catch {
      // private mode: the choice lasts for this page only
    }
  }, []);

  const retry = useCallback(() => {
    if (engine) {
      void engine.load().catch(() => undefined);
      return;
    }
    // the engine module itself failed to load: try creating it again
    creating.current = false;
    setStatus({ phase: "idle" });
    setAttempt((n) => n + 1);
  }, [engine]);

  const downloadAnyway = useCallback(() => {
    if (!engine) return;
    void engine.load({ ignoreSaveData: true }).catch(() => undefined);
  }, [engine]);

  const agreeToDownload = useCallback(() => {
    if (!engine) return;
    void engine.load({ consent: true }).catch(() => undefined);
  }, [engine]);

  const touch = useCallback(() => {
    touched.current = true;
    memory.current?.used();
    const phase = engine?.status().phase;
    if (phase === "idle" || phase === "asleep" || phase === "downloading") void engine?.load().catch(() => undefined);
  }, [engine]);

  const setBusy = useCallback((busy: boolean) => memory.current?.setBusy(busy), []);

  return { available: !!url, modelUrl: url ?? null, mode, setMode, engine, status, retry, downloadAnyway, agreeToDownload, touch, setBusy };
}
