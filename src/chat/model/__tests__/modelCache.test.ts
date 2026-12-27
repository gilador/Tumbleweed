/**
 * Old cached models are removed only after the download matches the manifest.
 * A fake model manager stands in for wllama. No browser storage check.
 */
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join, resolve } from "path";
import {
  createSha256,
  dropStaleModels,
  effectiveSaveData,
  loadCachedOrDownload,
  MODEL_SHA256_MEMORY_KEY,
  modelAddress,
  planModelLoad,
  readSaveData,
  sha256Hex,
  whenIdle,
  type CachedModelFile,
} from "../modelCache";

const core = resolve(__dirname, "..", "..", "..", "..");
const manifest = JSON.parse(readFileSync(join(core, "model-release.json"), "utf8")) as {
  url: string;
  bytes: number;
  sha256: string;
};

function nodeSha(parts: Uint8Array[]): string {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest("hex");
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function asBlob(bytes: Uint8Array<ArrayBufferLike>): Blob {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Blob([copy]);
}

function cached(url: string, bytes: Uint8Array, remove = jest.fn(async () => undefined)): CachedModelFile & { remove: jest.Mock } {
  return {
    url,
    size: bytes.length,
    open: jest.fn(async () => [asBlob(bytes)]),
    remove,
  };
}

describe("sha256", () => {
  it("matches node crypto across block boundaries and split updates", () => {
    expect(sha256Hex(new Uint8Array())).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    for (const n of [1, 55, 56, 63, 64, 65, 200, 1000]) {
      const bytes = new Uint8Array(n);
      for (let i = 0; i < n; i++) bytes[i] = (i * 17 + 3) & 0xff;
      expect(sha256Hex(bytes)).toBe(nodeSha([bytes]));
      const hasher = createSha256();
      hasher.update(bytes.subarray(0, 10));
      hasher.update(bytes.subarray(10, 70));
      hasher.update(bytes.subarray(70));
      expect(hasher.hex()).toBe(nodeSha([bytes]));
    }
  });

  it("reuses one block buffer", () => {
    const real = globalThis.Uint32Array;
    let blocks = 0;
    const Counted = class extends real {
      constructor(arg?: ArrayBuffer | ArrayLike<number> | number) {
        super(arg as number);
        if (typeof arg === "number" && arg === 64) blocks += 1;
      }
    };
    globalThis.Uint32Array = Counted as unknown as Uint32ArrayConstructor;
    try {
      const bytes = new Uint8Array(200);
      for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;
      expect(sha256Hex(bytes)).toBe(nodeSha([bytes]));
      expect(blocks).toBe(1);
    } finally {
      globalThis.Uint32Array = real;
    }
  });
});

describe("planModelLoad", () => {
  const current = "https://example.com/new.gguf";
  const older = "https://example.com/old.gguf";

  it("a first download is not an update, even with data saver", () => {
    expect(planModelLoad(current, [], false, undefined, true)).toEqual({ kind: "download", updating: false });
    expect(planModelLoad(current, [], true, undefined, true)).toEqual({ kind: "download", updating: false });
    expect(planModelLoad(current, [current], true)).toEqual({ kind: "download", updating: false });
  });

  it("with no model file, nothing is downloaded before consent", () => {
    expect(planModelLoad(current, [], false)).toEqual({ kind: "needsConsent" });
    expect(planModelLoad(current, [], true)).toEqual({ kind: "needsConsent" });
  });

  it("an older cached file is an update, and data saver skips that download", () => {
    expect(planModelLoad(current, [older], false)).toEqual({ kind: "download", updating: true });
    expect(planModelLoad(current, [older, current], false)).toEqual({ kind: "download", updating: false });
    expect(planModelLoad(current, [older], true)).toEqual({ kind: "needsDownload" });
    expect(planModelLoad(current, [older, current], true)).toEqual({ kind: "download", updating: false });
  });

  it("only an exact URL counts as the current file", () => {
    expect(planModelLoad(current, [current + "?x=1"], false)).toEqual({ kind: "download", updating: true });
  });

  it("a developer override is not an update when the manifest model is cached", () => {
    const manifest = "https://huggingface.co/gor84/tumbleweed-commands/resolve/x/model.gguf";
    const override = "http://localhost/tumbleweed/__model/local.gguf";
    expect(planModelLoad(override, [manifest], false, manifest)).toEqual({ kind: "download", updating: false });
    expect(planModelLoad(override, [manifest], true, manifest)).toEqual({ kind: "download", updating: false });
    expect(planModelLoad(manifest, [override], true, manifest)).toEqual({ kind: "needsDownload" });
    expect(planModelLoad(manifest, [override], false, manifest)).toEqual({ kind: "download", updating: true });
  });
});

describe("loadCachedOrDownload", () => {
  const address = "https://example.com/new.gguf";

  function manager(urls: string[]) {
    type Download = (
      source?: { url: string },
      options?: { progressCallback?: (progress: { loaded: number; total: number }) => void },
    ) => Promise<{ url: string; size: number; open: () => Promise<Blob[]>; remove: () => Promise<void> }>;
    const download = jest.fn(async () => ({
      url: address,
      size: 1,
      open: async () => [] as Blob[],
      remove: async () => undefined,
    })) as jest.MockedFunction<Download>;
    return {
      download,
      getModels: jest.fn(async () => urls.map((url) => ({ url }))),
      getModelOrDownload: download,
    };
  }

  it("does not download or signal a download when data saver skips an update", async () => {
    const models = manager(["https://example.com/old.gguf"]);
    const onDownload = jest.fn();
    const warn = jest.fn();
    const got = await loadCachedOrDownload(models, address, true, jest.fn(), onDownload, warn);
    expect(got.kind).toBe("needsDownload");
    expect(models.download).not.toHaveBeenCalled();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("downloads the exact address when an older file is cached and data saver is off", async () => {
    const models = manager(["https://example.com/old.gguf"]);
    const progress = jest.fn();
    const onDownload = jest.fn();
    models.download.mockImplementation(async (source, options) => {
      options?.progressCallback?.({ loaded: 4, total: 8 });
      return { url: source?.url ?? address, size: 8, open: async () => [], remove: async () => undefined };
    });
    const got = await loadCachedOrDownload(models, address, false, progress, onDownload, jest.fn());
    expect(onDownload).toHaveBeenCalledWith(true, false);
    expect(models.download).toHaveBeenCalledWith({ url: address }, expect.any(Object));
    expect(progress).toHaveBeenCalledWith(4, 8, true);
    expect(got).toMatchObject({ kind: "file", updating: true });
  });

  it("retry stays on needsDownload; download anyway proceeds to download", async () => {
    const models = manager(["https://example.com/old.gguf"]);
    const retry = await loadCachedOrDownload(models, address, effectiveSaveData(true, false), jest.fn(), jest.fn(), jest.fn(), address);
    expect(retry.kind).toBe("needsDownload");
    expect(models.download).not.toHaveBeenCalled();

    const anyway = await loadCachedOrDownload(models, address, effectiveSaveData(true, true), jest.fn(), jest.fn(), jest.fn(), address);
    expect(anyway).toMatchObject({ kind: "file", updating: true });
    expect(models.download).toHaveBeenCalledTimes(1);

    models.download.mockClear();
    const again = await loadCachedOrDownload(models, address, effectiveSaveData(true, false), jest.fn(), jest.fn(), jest.fn(), address);
    expect(again.kind).toBe("needsDownload");
    expect(models.download).not.toHaveBeenCalled();
  });

  it("a developer override does not show an update when the manifest model is cached", async () => {
    const manifest = "https://example.com/manifest.gguf";
    const override = "http://localhost/tumbleweed/__model/local.gguf";
    const models = manager([manifest]);
    const onDownload = jest.fn();
    const got = await loadCachedOrDownload(models, override, true, undefined, onDownload, jest.fn(), manifest);
    expect(got).toMatchObject({ kind: "file", updating: false });
    expect(onDownload).toHaveBeenCalledWith(false, false);
    expect(models.download).toHaveBeenCalled();
  });

  it("does not download on a first visit before consent", async () => {
    const models = manager([]);
    const onDownload = jest.fn();
    expect(await loadCachedOrDownload(models, address, false, undefined, onDownload, jest.fn())).toEqual({ kind: "needsConsent" });
    expect(models.download).not.toHaveBeenCalled();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("still downloads a first visit when data saver is on, once agreed", async () => {
    const models = manager([]);
    const onDownload = jest.fn();
    await loadCachedOrDownload(models, address, true, undefined, onDownload, jest.fn(), undefined, true);
    expect(onDownload).toHaveBeenCalledWith(false, false);
    expect(models.download).toHaveBeenCalledWith({ url: address }, expect.any(Object));
  });

  it("once agreed, downloads when the cache cannot be listed", async () => {
    const download = jest.fn(async () => ({ url: address }));
    const warn = jest.fn();
    const got = await loadCachedOrDownload(
      { getModels: async () => { throw new Error("opfs"); }, getModelOrDownload: download },
      address,
      true,
      undefined,
      undefined,
      warn,
      undefined,
      true,
    );
    expect(got.kind).toBe("file");
    expect(download).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("could not list cached models", expect.any(Error));
  });
});

describe("whenIdle", () => {
  afterEach(() => {
    delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  });

  it("passes a timeout to requestIdleCallback and falls back to a timer", async () => {
    const ric = jest.fn((cb: () => void, opts?: { timeout: number }) => {
      expect(opts?.timeout).toBeGreaterThan(0);
      cb();
      return 1;
    });
    globalThis.requestIdleCallback = ric as unknown as typeof requestIdleCallback;
    await whenIdle();
    expect(ric).toHaveBeenCalled();
    delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
    await whenIdle();
  });
});

describe("dropStaleModels", () => {
  beforeEach(() => {
    const memory = new Map<string, string>();
    const store: Storage = {
      getItem: (key) => (memory.has(key) ? memory.get(key)! : null),
      setItem: (key, value) => {
        memory.set(key, String(value));
      },
      removeItem: (key) => {
        memory.delete(key);
      },
      clear: () => memory.clear(),
      key: (index) => [...memory.keys()][index] ?? null,
      get length() {
        return memory.size;
      },
    };
    Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true, writable: true });
    delete (globalThis as { requestIdleCallback?: unknown }).requestIdleCallback;
  });
  const pinUrl = "https://example.com/new.gguf";
  const body = bytesOf("new-model");
  const pin = { url: pinUrl, bytes: body.length, sha256: sha256Hex(body) };

  function setup(extra: CachedModelFile[] = []) {
    const current = cached(pinUrl, body);
    const warn = jest.fn();
    const getModels = jest.fn(async () => [current, ...extra]);
    return { current, warn, manager: { getModels } };
  }

  it("removes every other exact address only after size and sha256 match", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const near = cached(pinUrl + "?x=1", bytesOf("near"));
    const { current, warn, manager } = setup([old, near]);
    const order: string[] = [];
    current.open = jest.fn(async () => {
      order.push("open");
      return [asBlob(body.subarray(0, 4)), asBlob(body.subarray(4))];
    });
    old.remove.mockImplementation(async () => {
      order.push("remove-old");
    });
    near.remove.mockImplementation(async () => {
      order.push("remove-near");
    });
    await dropStaleModels(manager, pinUrl, current, pin, warn);
    expect(order[0]).toBe("open");
    expect(order.slice(1).sort()).toEqual(["remove-near", "remove-old"]);
    expect(current.remove).not.toHaveBeenCalled();
    expect(manager.getModels).toHaveBeenCalledWith({ includeInvalid: true });
    expect(warn).not.toHaveBeenCalled();
  });

  it("removes nothing when the sha256 or the size does not match", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const mismatch = setup([old]);
    await dropStaleModels(mismatch.manager, pinUrl, mismatch.current, { ...pin, sha256: "ab".repeat(32) }, mismatch.warn);
    expect(mismatch.current.open).toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
    expect(mismatch.warn).toHaveBeenCalledWith("kept older cached models; the download does not match the release");

    const wrongSize = setup([old]);
    wrongSize.current.size = pin.bytes + 1;
    await dropStaleModels(wrongSize.manager, pinUrl, wrongSize.current, pin, wrongSize.warn);
    expect(wrongSize.current.open).not.toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
    expect(wrongSize.warn).toHaveBeenCalledWith("kept older cached models; the download size does not match the release");
  });

  it("removes nothing when the file cannot be read", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const { current, warn, manager } = setup([old]);
    current.open = jest.fn(async () => {
      throw new Error("unreadable");
    });
    await expect(dropStaleModels(manager, pinUrl, current, pin, warn)).resolves.toBeUndefined();
    expect(old.remove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("kept older cached models; the download could not be checked", expect.any(Error));
  });

  it("logs a delete failure and still removes the other files", async () => {
    const bad = cached("https://example.com/a.gguf", bytesOf("a"), jest.fn(async () => { throw new Error("busy"); }));
    const good = cached("https://example.com/b.gguf", bytesOf("b"));
    const { current, warn, manager } = setup([bad, good]);
    await expect(dropStaleModels(manager, pinUrl, current, pin, warn)).resolves.toBeUndefined();
    expect(bad.remove).toHaveBeenCalled();
    expect(good.remove).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("could not remove cached model https://example.com/a.gguf", expect.any(Error));
  });

  it("does not hash or delete when nothing else is cached", async () => {
    const { current, warn, manager } = setup();
    await dropStaleModels(manager, pinUrl, current, pin, warn);
    expect(current.open).not.toHaveBeenCalled();
    expect(current.remove).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("a developer override URL is not the manifest URL, so other caches stay", async () => {
    const remove = jest.fn();
    const getModels = jest.fn(async () => [{ url: manifest.url, size: 1, open: async () => [], remove }]);
    const warn = jest.fn();
    const dev = cached("http://localhost/tumbleweed/__model/local.gguf", bytesOf("local"));
    await dropStaleModels({ getModels }, dev.url, dev, manifest, warn);
    expect(getModels).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(dev.remove).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("does not delete when the downloaded address is not the address that was requested", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const { current, warn, manager } = setup([old]);
    await dropStaleModels(manager, pinUrl, { ...current, url: pinUrl + "/other" }, pin, warn);
    expect(manager.getModels).not.toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
  });

  it("does not hash until the idle callback", async () => {
    const held: { fire: (() => void) | null } = { fire: null };
    globalThis.requestIdleCallback = ((cb: () => void) => {
      held.fire = cb;
      return 1;
    }) as typeof requestIdleCallback;
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const { current, warn, manager } = setup([old]);
    const pending = dropStaleModels(manager, pinUrl, current, pin, warn);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(current.open).not.toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
    if (!held.fire) throw new Error("idle was not requested");
    held.fire();
    await pending;
    expect(current.open).toHaveBeenCalled();
    expect(old.remove).toHaveBeenCalled();
  });

  it("remembers a verified download and does not hash it again", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const first = setup([old]);
    await dropStaleModels(first.manager, pinUrl, first.current, pin, first.warn);
    expect(first.current.open).toHaveBeenCalledTimes(1);
    expect(old.remove).toHaveBeenCalledTimes(1);
    const stored = globalThis.localStorage.getItem(MODEL_SHA256_MEMORY_KEY);
    expect(stored).toContain("verified");
    expect(stored).toContain(pinUrl);
    expect(stored).not.toContain("pakal-shmira-shiftState");

    const oldAgain = cached("https://example.com/old.gguf", bytesOf("old"));
    const second = setup([oldAgain]);
    globalThis.requestIdleCallback = (() => 1) as typeof requestIdleCallback;
    await dropStaleModels(second.manager, pinUrl, second.current, pin, second.warn);
    expect(second.current.open).not.toHaveBeenCalled();
    expect(oldAgain.remove).toHaveBeenCalledTimes(1);
  });

  it("remembers a mismatch and does not remove or hash again", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const { current, warn, manager } = setup([old]);
    const bad = { ...pin, sha256: "ab".repeat(32) };
    await dropStaleModels(manager, pinUrl, current, bad, warn);
    expect(current.open).toHaveBeenCalledTimes(1);
    expect(old.remove).not.toHaveBeenCalled();
    expect(globalThis.localStorage.getItem(MODEL_SHA256_MEMORY_KEY)).toContain("mismatch");

    (current.open as jest.Mock).mockClear();
    warn.mockClear();
    globalThis.requestIdleCallback = (() => 1) as typeof requestIdleCallback;
    await dropStaleModels(manager, pinUrl, current, bad, warn);
    expect(current.open).not.toHaveBeenCalled();
    expect(old.remove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("kept older cached models; the download does not match the release");
  });

  it("hashes a re-download whose etag differs from a remembered mismatch", async () => {
    const old = cached("https://example.com/old.gguf", bytesOf("old"));
    const { current, warn, manager } = setup([old]);
    const bad = { ...pin, sha256: "ab".repeat(32) };
    await dropStaleModels(manager, pinUrl, { ...current, etag: "v1" }, bad, warn);
    expect(old.remove).not.toHaveBeenCalled();

    (current.open as jest.Mock).mockClear();
    await dropStaleModels(manager, pinUrl, { ...current, etag: "v2" }, pin, warn);
    expect(current.open).toHaveBeenCalledTimes(1);
    expect(old.remove).toHaveBeenCalledTimes(1);
  });

  it("checks model-release.json only after the engine is ready", () => {
    const engine = readFileSync(join(__dirname, "..", "engine.ts"), "utf8");
    const ready = engine.indexOf('setStatus({ phase: "ready" })');
    const drop = engine.indexOf("dropStaleModels(w.modelManager, address, downloaded");
    expect(ready).toBeGreaterThan(-1);
    expect(drop).toBeGreaterThan(ready);
    expect(engine.slice(drop, drop + 280)).toContain("url: release.url");
    expect(engine.slice(drop, drop + 280)).toContain("bytes: release.bytes");
    expect(engine.slice(drop, drop + 500)).toContain("sha256: release.sha256");
    expect(engine).toContain("etag: model.files[0]?.metadata?.etag");
    expect(engine).toContain('import release from "../../../model-release.json"');
    expect(engine.indexOf('phase: "needsDownload"')).toBeLessThan(engine.indexOf("w.loadModel("));
    expect(engine).toContain("loadCachedOrDownload(");
    expect(engine).toContain("effectiveSaveData(readSaveData(), ignoreSaveData)");
    expect(engine).toContain("release.url");
    const mode = readFileSync(join(__dirname, "..", "useFreeTextMode.ts"), "utf8");
    const retryFn = mode.slice(mode.indexOf("const retry ="), mode.indexOf("const downloadAnyway"));
    expect(retryFn).toContain("engine.load()");
    expect(retryFn).not.toContain("ignoreSaveData");
    expect(mode.slice(mode.indexOf("const downloadAnyway"))).toContain("engine.load({ ignoreSaveData: true })");
    const panel = readFileSync(join(__dirname, "..", "..", "ChatPanel.tsx"), "utf8");
    expect(panel).toContain("onRetry={free.retry}");
    expect(panel).toContain("onDownloadAnyway={free.downloadAnyway}");
  });
});

describe("model address and data saver", () => {
  it("keeps an absolute manifest URL and resolves an override away from it", () => {
    expect(modelAddress(manifest.url, "https://gor84.com/tumbleweed/")).toBe(manifest.url);
    expect(modelAddress("/tumbleweed/__model/local.gguf", "http://localhost:5273/tumbleweed/")).not.toBe(manifest.url);
  });

  it("reads navigator.connection.saveData", () => {
    expect(readSaveData({})).toBe(false);
    expect(readSaveData({ connection: { saveData: false } })).toBe(false);
    expect(readSaveData({ connection: { saveData: true } })).toBe(true);
  });
});
