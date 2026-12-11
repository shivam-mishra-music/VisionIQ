export const MODEL = "Xenova/clip-vit-base-patch32";
export const REVISION = "6b7c523703ae26e39be4b03774966f8571c7f523";
export const VISION_DTYPE = "int8";
export const VISION_BYTES = 88_653_921;
export type TextPrecision = "int8" | "fp16" | "fp32";
export const TEXT_DTYPE: TextPrecision = "fp32";
export const TEXT_BYTES = 256_287_971;
export type Encoder = "vision" | "text";
export const INTERVAL = 1;
export const BATCH = 4;
export const MAX_SECONDS = 180;
export const MAX_BYTES = 256 * 1024 ** 2;
export type Device = "wasm" | "webgpu";
export type Preference = Device | "auto";

export type Pixels = {
  rgba: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
};

export type Work =
  | { type: "load"; preference: Preference; runtime: string; localModelMirror?: boolean; scope?: Encoder | "both"; textDtype?: TextPrecision }
  | { type: "images"; frames: Pixels[] }
  | { type: "text"; query: string };

export type Reply = {
  id: number;
  device?: Device;
  vectors?: Float32Array<ArrayBuffer>;
  error?: string;
  notice?: string;
  loadMs?: number;
  progress?: { file: string; loaded: number; total?: number };
};

export type Metrics = {
  loadMs: number;
  decodeMs: number;
  embeddingMs: number;
  indexMs: number;
  cacheHit: boolean;
};
