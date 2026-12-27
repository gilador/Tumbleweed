/**
 * Cached model files. An older file is removed only after the download matches the manifest:
 * the exact URL passed to getModelOrDownload, its byte size, and its sha256. A developer
 * override is not that URL, so other caches stay and it is not an update.
 * Data saver skips an update download: the old file stays and is not loaded.
 * With no model file at all, nothing is downloaded until the person agrees (ADR 0004).
 * The digest runs in a worker, once the page is idle after the engine is ready. The result
 * (verified or mismatch) is remembered per model URL, file size, and etag in localStorage,
 * not in the roster save. A new download (different etag or size) is checked again.
 * A mismatch removes nothing.
 */
import { hashBlobs } from "./sha256";

export { createSha256, sha256Hex } from "./sha256";

/** Jest has no Vite worker. The browser hashes off the main thread. */
function hashInWorker(): boolean {
  if (typeof Worker === "undefined") return false;
  if (typeof process !== "undefined" && process.env.JEST_WORKER_ID) return false;
  return true;
}

async function sha256OfBlobs(blobs: Blob[]): Promise<{ hex: string; bytes: number }> {
  if (!hashInWorker()) return hashBlobs(blobs);
  const { hashBlobsInWorker } = await import("./sha256WorkerClient");
  return hashBlobsInWorker(blobs);
}

/** The exact string passed to getModelOrDownload. */
export function modelAddress(modelUrl: string, base: string): string {
  return new URL(modelUrl, base).href;
}

export function readSaveData(nav?: { connection?: { saveData?: boolean } }): boolean {
  const target = nav ?? (typeof navigator === "undefined" ? undefined : (navigator as { connection?: { saveData?: boolean } }));
  return target?.connection?.saveData === true;
}

/** Retry leaves `ignoreSaveData` false. Download anyway sets it, for this load only. */
export function effectiveSaveData(saveData: boolean, ignoreSaveData: boolean): boolean {
  return ignoreSaveData ? false : saveData;
}

/** The answer to the first download: "yes" lets an interrupted one go on without asking again, "no" hides the question until the next message. */
export const MODEL_CONSENT_KEY = "tumbleweed.freeTextModelConsent";

export function readDownloadConsent(): "yes" | "no" | null {
  try {
    const answer = globalThis.localStorage?.getItem(MODEL_CONSENT_KEY);
    return answer === "yes" || answer === "no" ? answer : null;
  } catch {
    return null;
  }
}

export function rememberDownloadConsent(answer: "yes" | "no"): void {
  try {
    globalThis.localStorage?.setItem(MODEL_CONSENT_KEY, answer);
  } catch {
    // private mode: the answer lasts for this page only
  }
}

export type ModelLoadPlan = { kind: "download"; updating: boolean } | { kind: "needsDownload" } | { kind: "needsConsent" };

/**
 * `updating` when this address is the manifest model, an older file is cached, and the current
 * file is missing. A partial current file is not in `cachedUrls` (invalid files are omitted).
 * Data saver then skips the download. A developer override (`address` is not `releaseUrl`) is not an update.
 * A device that already has a model file agreed to one before, so only an empty cache asks for consent.
 */
export function planModelLoad(
  address: string,
  cachedUrls: readonly string[],
  saveData: boolean,
  releaseUrl?: string,
  consented = false,
): ModelLoadPlan {
  if (cachedUrls.length === 0 && !consented) return { kind: "needsConsent" };
  const hasCurrent = cachedUrls.some((url) => url === address);
  const hasOther = cachedUrls.some((url) => url !== address);
  const updating = !hasCurrent && hasOther && (releaseUrl === undefined || address === releaseUrl);
  if (updating && saveData) return { kind: "needsDownload" };
  return { kind: "download", updating };
}

export interface CachedModelFile {
  url: string;
  size: number;
  /** wllama stores the download's ETag. A new download gets a new one. */
  etag?: string;
  open(): Promise<Blob[]>;
  remove(): Promise<void>;
}

type Warn = (message: string, error?: unknown) => void;

const defaultWarn: Warn = (message, error) => {
  if (error === undefined) console.warn(`[free-text model] ${message}`);
  else console.warn(`[free-text model] ${message}`, error);
};

export async function loadCachedOrDownload<T>(
  manager: {
    getModels(): Promise<{ url: string }[]>;
    getModelOrDownload(
      source: { url: string },
      options?: { progressCallback?: (progress: { loaded: number; total: number }) => void },
    ): Promise<T>;
  },
  address: string,
  saveData: boolean,
  progress?: (loaded: number, total: number, updating: boolean) => void,
  onDownload?: (updating: boolean, cached: boolean) => void,
  warn: Warn = defaultWarn,
  releaseUrl?: string,
  consented = false,
): Promise<{ kind: "needsDownload" } | { kind: "needsConsent" } | { kind: "file"; updating: boolean; model: T }> {
  let urls: string[] = [];
  try {
    // Omits an invalid or partial file, so a half-downloaded current model still counts as missing.
    urls = (await manager.getModels()).map((model) => model.url);
  } catch (error) {
    warn("could not list cached models", error);
  }
  const plan = planModelLoad(address, urls, saveData, releaseUrl, consented);
  // Not called on a skipped update (the old file is kept and is not loaded) or before consent.
  if (plan.kind !== "download") return plan;
  onDownload?.(plan.updating, urls.includes(address));
  const model = await manager.getModelOrDownload(
    { url: address },
    { progressCallback: ({ loaded, total }) => progress?.(loaded, total, plan.updating) },
  );
  return { kind: "file", updating: plan.updating, model };
}

/** Per model URL. Not the roster save (`pakal-shmira-shiftState`). */
export const MODEL_SHA256_MEMORY_KEY = "tumbleweed.freeTextModelSha256";

interface ShaMemoryEntry {
  url: string;
  bytes: number;
  sha256: string;
  /** The cached file's own size, not the manifest size. */
  fileBytes: number;
  /** Empty when wllama did not store an ETag. */
  etag: string;
  result: "verified" | "mismatch";
}

function sha256Store(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isShaMemoryEntry(x: unknown): x is ShaMemoryEntry {
  if (typeof x !== "object" || x === null) return false;
  const r = x as ShaMemoryEntry;
  return (
    (r.result === "verified" || r.result === "mismatch") &&
    typeof r.url === "string" &&
    typeof r.bytes === "number" &&
    typeof r.sha256 === "string" &&
    typeof r.fileBytes === "number" &&
    typeof r.etag === "string"
  );
}

function readSha256Memory(): ShaMemoryEntry[] {
  const store = sha256Store();
  if (!store) return [];
  try {
    const raw = store.getItem(MODEL_SHA256_MEMORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isShaMemoryEntry);
  } catch {
    return [];
  }
}

function readSha256Result(
  url: string,
  pin: { bytes: number; sha256: string },
  file: { size: number; etag?: string },
): "verified" | "mismatch" | null {
  const sha = pin.sha256.toLowerCase();
  const etag = file.etag ?? "";
  const hit = readSha256Memory().find(
    (r) => r.url === url && r.bytes === pin.bytes && r.sha256 === sha && r.fileBytes === file.size && r.etag === etag,
  );
  return hit?.result ?? null;
}

function writeSha256Result(
  url: string,
  pin: { bytes: number; sha256: string },
  file: { size: number; etag?: string },
  result: "verified" | "mismatch",
): void {
  const store = sha256Store();
  if (!store) return;
  const sha = pin.sha256.toLowerCase();
  const etag = file.etag ?? "";
  const next = readSha256Memory().filter((r) => !(r.url === url && r.fileBytes === file.size && r.etag === etag));
  next.push({ url, bytes: pin.bytes, sha256: sha, fileBytes: file.size, etag, result });
  try {
    store.setItem(MODEL_SHA256_MEMORY_KEY, JSON.stringify(next));
  } catch {
    // private mode or a full quota: the next start hashes again
  }
}

/** Wait until the page is idle. `timeout` is the longest wait; without requestIdleCallback, a timer fires. */
export function whenIdle(timeoutMs = 2000): Promise<void> {
  return new Promise((resolve) => {
    const ric = globalThis.requestIdleCallback;
    if (typeof ric === "function") {
      ric(() => resolve(), { timeout: timeoutMs });
      return;
    }
    setTimeout(resolve, 0);
  });
}

/**
 * Remove cached files whose address is not `address`. No remove() until `address` is the manifest
 * URL and the downloaded file's size and sha256 match. Delete failures are logged and ignored.
 * The hash starts only when the page is idle, and a remembered result is not hashed again.
 */
export async function dropStaleModels(
  manager: { getModels(opts?: { includeInvalid?: boolean }): Promise<CachedModelFile[]> },
  address: string,
  downloaded: CachedModelFile,
  pin: { url: string; bytes: number; sha256: string },
  warn: Warn = defaultWarn,
): Promise<void> {
  if (address !== pin.url || downloaded.url !== address) return;
  const prior = readSha256Result(address, pin, downloaded);
  if (prior === "mismatch") {
    warn("kept older cached models; the download does not match the release");
    return;
  }
  let cached: CachedModelFile[];
  try {
    cached = await manager.getModels({ includeInvalid: true });
  } catch (error) {
    warn("could not list cached models", error);
    return;
  }
  const others = cached.filter((model) => model.url !== address);
  if (others.length === 0) return;
  if (downloaded.size !== pin.bytes) {
    warn("kept older cached models; the download size does not match the release");
    return;
  }
  if (prior !== "verified") {
    await whenIdle();
    let hashed: { hex: string; bytes: number };
    try {
      hashed = await sha256OfBlobs(await downloaded.open());
    } catch (error) {
      warn("kept older cached models; the download could not be checked", error);
      return;
    }
    const match = hashed.bytes === pin.bytes && hashed.hex === pin.sha256.toLowerCase();
    writeSha256Result(address, pin, downloaded, match ? "verified" : "mismatch");
    if (!match) {
      warn("kept older cached models; the download does not match the release");
      return;
    }
  }
  for (const model of others) {
    try {
      await model.remove();
    } catch (error) {
      warn(`could not remove cached model ${model.url}`, error);
    }
  }
}
