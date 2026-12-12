import { VISION_DTYPE, INTERVAL, MODEL, REVISION, type Device } from "./protocol";

const DATABASE = "visioniq-local-v1";
const STORE = "indexes";

export type VideoIndex = {
  duration: number;
  times: number[];
  vectors: Float32Array<ArrayBuffer>;
  previews: Blob[];
  device: Device;
};

export async function indexKey(file: File, signal: AbortSignal, interval = INTERVAL) {
  const chunkSize = 8 * 1024 ** 2;
  const hashes = new Uint8Array(Math.ceil(file.size / chunkSize) * 32);
  for (let offset = 0; offset < file.size; offset += chunkSize) {
    signal.throwIfAborted();
    const bytes = await file.slice(offset, offset + chunkSize).arrayBuffer();
    hashes.set(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), offset / chunkSize * 32);
  }
  signal.throwIfAborted();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", hashes));
  const key = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [MODEL, REVISION, VISION_DTYPE, "transformers-4.3.2-rvfc-v1", interval, file.size, key].join(":");
}

async function storeRequest<T>(
  mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    signal?.throwIfAborted();
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const abort = () => transaction.abort();
      signal?.addEventListener("abort", abort, { once: true });
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        signal?.removeEventListener("abort", abort);
        resolve(request.result);
      };
      transaction.onabort = () => {
        signal?.removeEventListener("abort", abort);
        reject(signal?.reason ?? transaction.error ?? new Error("IndexedDB transaction aborted."));
      };
    });
  } finally {
    database.close();
  }
}

export const readIndex = (key: string) => storeRequest<VideoIndex | undefined>("readonly", (store) => store.get(key));
export const writeIndex = (key: string, value: VideoIndex, signal: AbortSignal) =>
  storeRequest("readwrite", (store) => store.put(value, key), signal);
export const clearIndexes = () => storeRequest("readwrite", (store) => store.clear());
