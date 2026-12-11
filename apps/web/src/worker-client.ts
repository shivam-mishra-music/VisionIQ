import type { Reply, Work } from "./protocol";

export class WorkerClient {
  private worker = new Worker(new URL("./clip.worker.ts", import.meta.url), { type: "module" });
  private id = 0;
  private pending?: { reject: (error: Error | DOMException) => void };

  constructor() {
    this.worker.onerror = (event) => this.pending?.reject(new Error(event.message || "Inference worker failed to start."));
  }

  call(work: Work, progress?: (message: Reply) => void, transfer: Transferable[] = []): Promise<Reply> {
    if (this.pending) return Promise.reject(new Error("Inference worker is busy."));
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending = { reject };
      this.worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.id !== id) return;
        if (data.progress || (data.notice && !data.device && !data.error)) {
          progress?.(data);
          return;
        }
        if (data.error) reject(new Error(data.error));
        else resolve(data);
      };
      this.worker.postMessage({ ...work, id }, transfer);
    }).finally(() => { this.pending = undefined; }) as Promise<Reply>;
  }

  close() {
    this.pending?.reject(new DOMException("Cancelled", "AbortError"));
    this.worker.terminate();
  }
}
