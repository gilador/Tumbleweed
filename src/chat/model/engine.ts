/**
 * The free-text engine in the browser: the trained model (GGUF through wllama, which runs
 * llama.cpp's own server code in a Web Worker, on WebGPU or WASM) and the reference planner
 * (Python, in Pyodide, in plannerWorker.ts).
 *
 * The model call mirrors scripts/stage2/eval/run_model.py, which produced the measured numbers:
 * llama-server `-c 8192 -np 1 --reasoning off --seed 42 --temp 0`, POST /v1/chat/completions with
 * [system = trained_system.md, user = render_input.render(fixture, command)], the model's own chat
 * template, temperature 0, seed 42, max_tokens 600, response_format json_schema (forms schema,
 * strict). wllama 4 passes the same request body to the same llama.cpp code.
 *
 * Network: only `config.modelUrl` (downloaded once, after the person agrees, then read from wllama's OPFS cache) and the
 * app's own bundled runtime files (engineAssetUrls.ts).
 */
import { Wllama, type WllamaLogger } from "@wllama/wllama";
import type { EngineConfig, EngineInfo, EngineStatus, FreeTextEngine, ParseResult } from "./engineTypes";
import type { Fixture, FormsDoc, PlannerAnswer, PlannerResponse } from "./contractTypes";
import { renderInput } from "./renderInput";
import { pyodideUrls, wllamaCompatWasmUrl, wllamaWasmUrl } from "./engineAssetUrls";
import release from "../../../model-release.json";
import { answersJson } from "./plannerCore";
import { cpuThreads } from "./cpuThreads";
import {
  dropStaleModels,
  effectiveSaveData,
  loadCachedOrDownload,
  modelAddress,
  readDownloadConsent,
  readSaveData,
  rememberDownloadConsent,
} from "./modelCache";
import PlannerWorker from "./plannerWorker?worker";
import systemPrompt from "./assets/trained_system.md?raw";
import formsSchemaText from "./assets/forms.schema.json?raw";

/** run_model.py's settings. */
export const MODEL_SETTINGS = {
  seed: 42,
  temperature: 0,
  maxTokens: 600,
  /** llama-server ran with -c 8192; 4096 is the fallback when the browser cannot hold that cache. */
  contextSizes: [8192, 4096],
} as const;

const FORMS_SCHEMA: unknown = JSON.parse(formsSchemaText);

/** The exact chat request (minus sampling) for one command; exported for checks. */
export function chatMessages(fixture: Fixture, command: string) {
  return [
    { role: "system" as const, content: systemPrompt },
    { role: "user" as const, content: renderInput(fixture, command) },
  ];
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Native llama.cpp log lines are kept (last few hundred) for diagnostics; debug noise is dropped. */
function makeLogger(lines: string[], onLine: (line: string) => void): WllamaLogger {
  const keep = (level: string, args: unknown[]) => {
    const line = `${level} ${args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")}`;
    onLine(line);
    lines.push(line);
    if (lines.length > 400) lines.splice(0, lines.length - 400);
  };
  return {
    debug: (...a: unknown[]) => keep("debug", a),
    log: (...a: unknown[]) => keep("log", a),
    warn: (...a: unknown[]) => {
      keep("warn", a);
      console.warn("[free-text model]", ...a);
    },
    error: (...a: unknown[]) => {
      keep("error", a);
      console.error("[free-text model]", ...a);
    },
  };
}

interface PlannerClient {
  ready: Promise<void>;
  plan(fixture: string, forms: string, answers: string): Promise<string>;
  terminate(): void;
}

function startPlanner(): PlannerClient {
  const worker = new PlannerWorker();
  let nextId = 1;
  const pending = new Map<number, { resolve: (t: string) => void; reject: (e: Error) => void }>();
  let settle!: { resolve: () => void; reject: (e: Error) => void };
  const ready = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
  worker.onmessage = (ev: MessageEvent) => {
    const m = ev.data;
    if (m.type === "ready") settle.resolve();
    else if (m.type === "failed") settle.reject(new Error(`planner did not start: ${m.message}`));
    else if (m.type === "result") {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (!p) return;
      if (m.ok) p.resolve(m.text);
      else p.reject(new Error(`planner error: ${m.error}`));
    }
  };
  worker.onerror = (ev: ErrorEvent) => {
    const err = new Error(`planner worker failed: ${ev.message || "unknown error"}`);
    settle.reject(err);
    for (const p of pending.values()) p.reject(err);
    pending.clear();
  };
  worker.postMessage({ type: "init", urls: pyodideUrls() });
  return {
    ready,
    plan(fixture, forms, answers) {
      const id = nextId++;
      return new Promise<string>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ type: "plan", id, fixture, forms, answers });
      });
    },
    terminate() {
      worker.terminate();
      const err = new Error("engine disposed");
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    },
  };
}

type AdapterInfo = { vendor?: string; architecture?: string; description?: string };

/** The WebGPU adapter's description ("" when unnamed), or null when the browser gives none. */
async function webGpuAdapter(): Promise<string | null> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: AdapterInfo } | null> } }).gpu;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const i = adapter.info ?? {};
    return [i.vendor, i.architecture, i.description].filter(Boolean).join(" ");
  } catch {
    return null;
  }
}

function isPhone(): boolean {
  const nav = navigator as unknown as { userAgentData?: { mobile?: boolean }; userAgent?: string };
  return nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod/i.test(nav.userAgent ?? "");
}

/**
 * The adapter the model will use, or null for the processor. Phones default to the plain-processor path: on a
 * Pixel's PowerVR GPU a read never finished and the whole phone stuttered, while one CPU core answered in 12 s.
 * ?gpu=1 / ?gpu=0 in the address overrides.
 */
async function gpuToUse(): Promise<string | null> {
  const gpuParam = new URLSearchParams(self.location.search).get("gpu");
  const gpuOff = gpuParam === "0" || (isPhone() && gpuParam !== "1");
  return gpuOff ? null : webGpuAdapter();
}

function isFormsDoc(x: unknown): x is FormsDoc {
  return typeof x === "object" && x !== null && !Array.isArray(x) && Array.isArray((x as FormsDoc).forms);
}

export function createFreeTextEngine(config: EngineConfig): FreeTextEngine {
  let status: EngineStatus = { phase: "idle" };
  const listeners = new Set<(s: EngineStatus) => void>();
  let loading: Promise<void> | null = null;
  let wllama: Wllama | null = null;
  let planner: PlannerClient | null = null;
  let info: EngineInfo | null = null;
  let generation = 0; // bumped by dispose(), so a load that finishes after it is dropped
  // one model call at a time (llama-server ran with one slot)
  let queue: Promise<unknown> = Promise.resolve();
  let consented = false; // agreed on this page, in case the browser cannot store it
  const nativeLog: string[] = [];
  // llama.cpp's "<device> model buffer size" lines of the current load
  let modelBuffers: string[] = [];
  const watchLog = (line: string) => {
    if (/model buffer size/.test(line)) modelBuffers.push(line);
  };

  const setStatus = (s: EngineStatus) => {
    status = s;
    for (const l of [...listeners]) {
      try {
        l(s);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const requireReady = () => {
    if (status.phase !== "ready" || !wllama || !planner) {
      throw new Error(`free-text engine is not ready (${status.phase})`);
    }
    return { model: wllama, plan: planner };
  };

  async function doLoad(gen: number, ignoreSaveData = false): Promise<void> {
    const stale = () => gen !== generation;
    const address = modelAddress(config.modelUrl, self.location.href);
    const w = new Wllama(
      { default: wllamaWasmUrl() },
      { logger: makeLogger(nativeLog, watchLog), allowOffline: true, parallelDownloads: 1 },
    );
    // the library's own default is a CDN copy, with no integrity check
    w.setCompat({ wasm: wllamaCompatWasmUrl() });
    wllama = w;
    let plannerClient: PlannerClient | null = null;
    const got = await loadCachedOrDownload(
      w.modelManager,
      address,
      effectiveSaveData(readSaveData(), ignoreSaveData),
      (loaded, total, updating) => {
        if (stale()) return;
        setStatus({
          phase: "downloading",
          loadedBytes: loaded,
          totalBytes: total > 0 ? total : null,
          ...(updating ? { updating: true } : {}),
        });
      },
      (updating) => {
        // planner first: it is small, and it starts while the model downloads
        plannerClient = startPlanner();
        plannerClient.ready.catch(() => undefined); // awaited below; no unhandled rejection meanwhile
        planner = plannerClient;
        if (stale()) return;
        setStatus({
          phase: "downloading",
          loadedBytes: 0,
          totalBytes: null,
          ...(updating ? { updating: true } : {}),
        });
      },
      undefined,
      release.url,
      consented || readDownloadConsent() === "yes",
    );
    if (stale()) return;
    // Data saver on an update: keep the old file, do not download it, do not load it.
    // First visit: nothing is downloaded until the person agrees.
    if (got.kind !== "file") {
      if (wllama === w) {
        wllama = null;
        await w.exit().catch(() => undefined);
      }
      if (stale()) return;
      const next: EngineStatus =
        got.kind === "needsConsent"
          ? { phase: "needsConsent", slow: (await gpuToUse()) !== null ? null : isPhone() ? "phone" : "noGpu" }
          : { phase: "needsDownload" };
      if (stale()) return;
      loading = null;
      setStatus(next);
      return;
    }
    const model = got.model;
    if (!plannerClient) throw new Error("planner did not start");
    if (stale()) return;
    setStatus({ phase: "starting" });
    const gpu = await gpuToUse();
    let lastError: unknown = null;
    let nCtx = 0;
    for (const n of MODEL_SETTINGS.contextSizes) {
      try {
        modelBuffers = [];
        await w.loadModel(model, {
          n_ctx: n,
          n_parallel: 1,
          kv_unified: false,
          seed: MODEL_SETTINGS.seed,
          // llama-server --reasoning off: enable_reasoning = 0 and enable_thinking = false for the template
          reasoning: false,
          // processor path: a phone-safe thread count (multi-threaded only on a cross-origin-isolated page)
          ...(gpu !== null ? {} : { n_gpu_layers: 0, n_threads: cpuThreads(navigator.hardwareConcurrency) }),
        });
        nCtx = n;
        break;
      } catch (e) {
        lastError = e;
        console.warn(`[free-text model] could not load with context ${n}: ${errorText(e)}`);
        await w.exit().catch(() => undefined);
      }
    }
    if (!nCtx) throw lastError ?? new Error("model did not load");
    await plannerClient.ready;
    if (stale()) return;
    // llama.cpp names the device of every weight buffer ("CPU model buffer size", "WebGPU ..."): an
    // adapter alone does not mean the weights went to it (e.g. a software adapter is not used)
    const onGpu = modelBuffers.some((l) => !/\bCPU(_\w+)? +model buffer size/.test(l));
    info = {
      backend: onGpu ? "webgpu" : "wasm",
      ...(onGpu && gpu ? { gpu } : {}),
      multiThread: w.isMultithread(),
      threads: w.getNumThreads(),
      nCtx,
      llamaCpp: Wllama.getLibllamaVersion(),
    };
    setStatus({ phase: "ready" });
    // After ready, so a failed download never deletes the only cached model. The hash waits for idle.
    // A mismatch removes nothing.
    if (!stale()) {
      try {
        const downloaded = {
          url: model.url,
          size: model.size,
          etag: model.files[0]?.metadata?.etag ?? "",
          open: () => model.open(),
          remove: () => model.remove(),
        };
        await dropStaleModels(w.modelManager, address, downloaded, {
          url: release.url,
          bytes: release.bytes,
          sha256: release.sha256,
        });
      } catch (e) {
        console.warn("[free-text model] could not remove old cached models", e);
      }
    }
  }

  const engine: FreeTextEngine = {
    status: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load(options?: { ignoreSaveData?: boolean; consent?: boolean }) {
      if (status.phase === "ready") return Promise.resolve();
      if (options?.consent) {
        consented = true;
        rememberDownloadConsent("yes");
      }
      if (loading) return loading;
      const gen = generation;
      loading = doLoad(gen, options?.ignoreSaveData === true).catch(async (e) => {
        if (gen !== generation) return;
        const message = errorText(e);
        planner?.terminate();
        planner = null;
        await wllama?.exit().catch(() => undefined);
        wllama = null;
        loading = null; // a later load() tries again
        setStatus({ phase: "error", message });
      });
      return loading;
    },
    parse(fixture, command) {
      let ready: ReturnType<typeof requireReady>;
      let messages: ReturnType<typeof chatMessages>;
      try {
        ready = requireReady();
        messages = chatMessages(fixture, command);
      } catch (e) {
        return Promise.reject(e);
      }
      const run = async (): Promise<ParseResult> => {
        const t0 = performance.now();
        const res = await ready.model.createChatCompletion({
          messages,
          temperature: MODEL_SETTINGS.temperature,
          seed: MODEL_SETTINGS.seed,
          max_tokens: MODEL_SETTINGS.maxTokens,
          response_format: {
            type: "json_schema",
            json_schema: { name: "forms", schema: FORMS_SCHEMA, strict: true },
          },
          cache_prompt: true,
        });
        const ms = performance.now() - t0;
        const choice = res.choices[0];
        const raw = choice?.message?.content ?? "";
        let forms: FormsDoc | null = null;
        try {
          const doc: unknown = JSON.parse(raw);
          forms = isFormsDoc(doc) ? doc : null;
        } catch {
          forms = null;
        }
        return {
          raw,
          forms,
          ms,
          finishReason: choice?.finish_reason ?? null,
          promptTokens: res.usage?.prompt_tokens,
          cachedTokens: res.usage?.prompt_tokens_details?.cached_tokens,
          outputTokens: res.usage?.completion_tokens,
        };
      };
      const p = queue.then(run, run);
      queue = p.catch(() => undefined);
      return p;
    },
    async plan(fixture: Fixture, forms: FormsDoc, answers?: PlannerAnswer[]): Promise<PlannerResponse> {
      const { plan } = requireReady();
      const text = await plan.plan(JSON.stringify(fixture), JSON.stringify(forms), answersJson(answers));
      return JSON.parse(text) as PlannerResponse;
    },
    async dispose() {
      generation++;
      loading = null;
      info = null;
      planner?.terminate();
      planner = null;
      const w = wllama;
      wllama = null;
      await w?.exit().catch(() => undefined);
      setStatus({ phase: "idle" });
    },
    info: () => info,
  };
  // not part of the interface: the last native llama.cpp log lines, for the dev console
  return Object.assign(engine, { nativeLog: () => [...nativeLog] });
}
