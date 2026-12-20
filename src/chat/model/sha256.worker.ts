/**
 * SHA-256 off the main thread. The page posts `{ blobs }` and gets `{ ok, hex, bytes }`
 * or `{ ok: false, message }`.
 */
import { hashBlobs } from "./sha256";

interface InMessage {
  blobs: Blob[];
}

interface WorkerScope {
  postMessage(message: unknown): void;
  onmessage: ((ev: MessageEvent<InMessage>) => void) | null;
}

const scope = self as unknown as WorkerScope;

scope.onmessage = async (ev) => {
  try {
    const hashed = await hashBlobs(ev.data.blobs);
    scope.postMessage({ ok: true, hex: hashed.hex, bytes: hashed.bytes });
  } catch (error) {
    scope.postMessage({ ok: false, message: error instanceof Error ? error.message : String(error) });
  }
};
