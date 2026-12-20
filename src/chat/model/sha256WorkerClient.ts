/**
 * One worker per check. The browser hashes the model file here, not on the main thread.
 */
export function hashBlobsInWorker(blobs: Blob[]): Promise<{ hex: string; bytes: number }> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./sha256.worker.ts", import.meta.url), { type: "module" });
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    const fail = (error: Error) => {
      worker.terminate();
      reject(error);
    };
    worker.onmessage = (ev: MessageEvent<{ ok?: boolean; hex?: string; bytes?: number; message?: string }>) => {
      worker.terminate();
      const data = ev.data;
      if (data?.ok === true && typeof data.hex === "string" && typeof data.bytes === "number") {
        resolve({ hex: data.hex, bytes: data.bytes });
      } else reject(new Error(data?.message || "sha256 worker failed"));
    };
    worker.onerror = () => fail(new Error("sha256 worker failed"));
    worker.postMessage({ blobs });
  });
}
