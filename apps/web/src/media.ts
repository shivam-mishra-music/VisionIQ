import type { Pixels } from "./protocol";

export async function waitForVideo(video: HTMLVideoElement, signal: AbortSignal) {
  if (video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = window.setTimeout(() => finish(new Error("Timed out opening the video.")), 15_000);
    function finish(error?: unknown) {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      video.removeEventListener("loadeddata", ready);
      video.removeEventListener("error", failed);
      if (error) reject(error); else resolve();
    }
    const ready = () => finish();
    const failed = () => finish(new Error("This browser could not decode the video."));
    const abort = () => finish(signal.reason);
    video.addEventListener("loadeddata", ready);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", abort, { once: true });
    if (video.error) failed();
  });
}

export function seekFrame(video: HTMLVideoElement, time: number, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    if (!video.requestVideoFrameCallback) throw new Error("This browser does not expose decoded video timestamps.");
    let callback: number;
    let timestamp: number | undefined;
    let seeked = false;
    const timer = window.setTimeout(() => finish(new Error(`Timed out decoding at ${time.toFixed(2)} s.`)), 10_000);
    function finish(error?: unknown) {
      window.clearTimeout(timer);
      video.cancelVideoFrameCallback(callback);
      video.removeEventListener("seeked", onSeek);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
      if (error) reject(error); else resolve(timestamp!);
    }
    const onSeek = () => {
      seeked = true;
      if (timestamp !== undefined) finish();
    };
    const failed = () => finish(new Error("The browser reported a video decode error."));
    const abort = () => finish(signal.reason);
    video.addEventListener("seeked", onSeek);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", abort, { once: true });
    callback = video.requestVideoFrameCallback((_, metadata) => {
      timestamp = metadata.mediaTime;
      if (seeked) finish();
    });
    video.currentTime = time;
  });
}

export function frameReader(video: HTMLVideoElement) {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const preview = document.createElement("canvas");
  const scale = Math.min(1, 224 / Math.max(canvas.width, canvas.height));
  preview.width = Math.max(1, Math.round(canvas.width * scale));
  preview.height = Math.max(1, Math.round(canvas.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const small = preview.getContext("2d");
  if (!context || !small) throw new Error("Canvas could not allocate a frame buffer.");
  return async (): Promise<{ pixels: Pixels; preview: Blob }> => {
    context.drawImage(video, 0, 0);
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    small.drawImage(canvas, 0, 0, preview.width, preview.height);
    const jpeg = await new Promise<Blob>((resolve, reject) => {
      preview.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Thumbnail generation failed.")), "image/jpeg", 0.75);
    });
    return { pixels: { rgba: image.data, width: canvas.width, height: canvas.height }, preview: jpeg };
  };
}
