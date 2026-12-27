/**
 * The free-text engine: the trained model plus the reference planner, both running in the browser.
 * The chat session talks only to this interface, so tests can pass a fake.
 */
import type { Fixture, FormsDoc, PlannerAnswer, PlannerResponse } from "./contractTypes";

/** "phone": the app keeps the model off a phone's GPU. "noGpu": the browser gives no WebGPU adapter. */
export type SlowReason = "phone" | "noGpu";

export type EngineStatus =
  | { phase: "idle" }
  /** The model file is being fetched. `totalBytes` is null when the server did not say. `updating` is an older cached file, not a first download. */
  | { phase: "downloading"; loadedBytes: number; totalBytes: number | null; updating?: boolean }
  /** Downloaded; the model and the planner are starting. `waking`: the file was on the device already, so this is short. */
  | { phase: "starting"; waking?: boolean }
  | { phase: "ready" }
  /** The file is on the device, and nothing is loaded: the memory is free. load() wakes it. */
  | { phase: "asleep" }
  | { phase: "error"; message: string }
  /** An update was not downloaded (data saver). The old file stays cached and is not loaded. */
  | { phase: "needsDownload" }
  /** No model file on this device and nobody agreed to download one yet. `slow`: why the model would run on the processor, or null when it uses the GPU. */
  | { phase: "needsConsent"; slow: SlowReason | null }
  /** A phone or tablet with too little memory for the model: it is never downloaded or loaded there, and this phase does not change. */
  | { phase: "unsupported" }
  /** The last page closed while it loaded the model (crashGuard.ts). Nothing is loaded until the person asks for it with load(). */
  | { phase: "crashed" };

export interface ParseResult {
  /** The model's output text, exactly as generated. */
  raw: string;
  /** `raw` parsed as JSON, or null when it is not a forms object. */
  forms: FormsDoc | null;
  /** Wall-clock time of the model call, in milliseconds. */
  ms: number;
  /** "stop", or "length" when the output hit the 600-token limit. Optional: fakes may leave it out. */
  finishReason?: string | null;
  /** Prompt tokens (system + user, with the chat template), of which `cachedTokens` were reused. */
  promptTokens?: number;
  cachedTokens?: number;
  outputTokens?: number;
}

/** The model was unloaded while the call ran, or before it. Reading writes nothing, so the call can be made again. */
export class EngineReleasedError extends Error {
  constructor() {
    super("the model was unloaded to free memory");
    this.name = "EngineReleasedError";
  }
}

export interface FreeTextEngine {
  status(): EngineStatus;
  /** Calls `listener` on every status change; returns the unsubscribe function. */
  subscribe(listener: (status: EngineStatus) => void): () => void;
  /**
   * Gets the file as load() does (the same consent, update and data saver rules) and stops at "asleep":
   * nothing is loaded into memory. A load() meanwhile makes the same run go on to "ready".
   */
  prepare(): Promise<void>;
  /**
   * Downloads (once; the browser keeps the file) and starts the model and the planner. Safe to call twice.
   * `ignoreSaveData` is Download anyway: this load only. Retry leaves it unset, so data saver still skips.
   * `consent` is the person agreeing to the first download; it is remembered on this device.
   */
  load(options?: { ignoreSaveData?: boolean; consent?: boolean }): Promise<void>;
  /** One model call: the rendered roster and command in, schema-forced forms out. Rejects when not ready. */
  parse(fixture: Fixture, command: string): Promise<ParseResult>;
  /** The reference planner: deterministic, no model call. Rejects when not ready. */
  plan(fixture: Fixture, forms: FormsDoc, answers?: PlannerAnswer[]): Promise<PlannerResponse>;
  /** Frees the memory of a ready or starting model. The file and this engine stay; load() wakes it. */
  release(): Promise<void>;
  dispose(): Promise<void>;
  /** How the model runs, once ready (null before). Optional: fakes may leave it out. */
  info?(): EngineInfo | null;
}

/** Diagnostics of the loaded model (for the dev console and logs; not needed to use the engine). */
export interface EngineInfo {
  /** "webgpu" when the browser gave a WebGPU adapter and the model was offloaded to it, else "wasm" (CPU). */
  backend: "webgpu" | "wasm";
  /** The WebGPU adapter (vendor, architecture, description as the browser gives them), when used. */
  gpu?: string;
  /** True when the CPU part runs multi-threaded (needs cross-origin isolation). */
  multiThread: boolean;
  threads: number;
  /** Context size the model was loaded with. */
  nCtx: number;
  /** llama.cpp version inside the wllama build. */
  llamaCpp: string;
}

export interface EngineConfig {
  /** Where the model file (GGUF) is served from. */
  modelUrl: string;
}
