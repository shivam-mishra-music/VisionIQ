import { AutoTokenizer, CLIPImageProcessor, CLIPTextModelWithProjection, CLIPVisionModelWithProjection, RawImage, env } from "@huggingface/transformers";
import { DIMENSION, normalize } from "./retrieval";
import {
  MODEL, REVISION, TEXT_DTYPE, VISION_DTYPE,
  type Device, type Encoder, type Preference, type Reply, type TextPrecision, type Work,
} from "./protocol";

type Placement = { device: Device; notice?: string };
type Vision = Placement & { processor: CLIPImageProcessor; model: CLIPVisionModelWithProjection };
type Text = Placement & {
  tokenizer: Awaited<ReturnType<typeof AutoTokenizer.from_pretrained>>;
  model: CLIPTextModelWithProjection;
  dtype: TextPrecision;
};

let vision: Vision | undefined;
let text: Text | undefined;
let preference: Preference = "wasm";
let textDtype: TextPrecision = TEXT_DTYPE;

function reply(message: Reply, transfer: Transferable[] = []) {
  self.postMessage(message, { transfer });
}

async function load(id: number, kind: Encoder, device: Device, notice?: string): Promise<Placement> {
  const progress_callback = (event: {
    status: string; file?: string; loaded?: number; total?: number;
  }) => {
    if (event.file && event.status === "progress" && typeof event.loaded === "number") {
      reply({ id, progress: { file: event.file, loaded: event.loaded, total: event.total } });
    }
  };
  const shared = { revision: REVISION, progress_callback };
  if (kind === "vision") {
    if (vision?.device === device) return vision;
    const previous = vision;
    vision = undefined;
    await previous?.model.dispose();
    const processor = await CLIPImageProcessor.from_pretrained(MODEL, shared);
    const model = await CLIPVisionModelWithProjection.from_pretrained(MODEL, { ...shared, device, dtype: VISION_DTYPE });
    vision = { processor, model, device, notice };
    return vision;
  }
  if (text?.device === device && text.dtype === textDtype) return text;
  const previous = text;
  text = undefined;
  await previous?.model.dispose();
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL, shared);
  const model = await CLIPTextModelWithProjection.from_pretrained(MODEL, { ...shared, device, dtype: textDtype });
  text = { tokenizer, model, device, notice, dtype: textDtype };
  return text;
}

async function prepare(id: number, kind: Encoder): Promise<Placement> {
  const current = kind === "vision" ? vision : text?.dtype === textDtype ? text : undefined;
  if (current) return current;
  if (preference === "wasm") return load(id, kind, "wasm");
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (await gpu?.requestAdapter().catch(() => null)) {
    try {
      return await load(id, kind, "webgpu");
    } catch {
      return load(id, kind, "wasm", "WebGPU could not load this encoder. Using WASM.");
    }
  }
  return load(id, kind, "wasm", preference === "webgpu" ? "No WebGPU adapter available. Using WASM." : undefined);
}

async function execute(work: Exclude<Work, { type: "load" }>) {
  if (work.type === "images" && vision) {
    const pixels = work.frames.map(({ rgba, width, height }) => new RawImage(rgba, width, height, 4));
    const inputs = await vision.processor(pixels);
    const { image_embeds } = await vision.model(inputs);
    const data = image_embeds.to("float32").data as Float32Array;
    const result = new Float32Array(work.frames.length * DIMENSION);
    if (data.length !== result.length) throw new Error("Unexpected vision output shape.");
    for (let row = 0; row < work.frames.length; row++) {
      result.set(normalize(data.subarray(row * DIMENSION, (row + 1) * DIMENSION)), row * DIMENSION);
    }
    return result;
  }
  if (work.type === "text" && text) {
    const inputs = text.tokenizer(work.query, { truncation: true, max_length: 77 });
    const { text_embeds } = await text.model(inputs);
    return normalize(text_embeds.to("float32").data as Float32Array);
  }
  throw new Error("Load the encoder before requesting inference.");
}

async function handle(work: Work & { id: number }) {
  const { id } = work;
  try {
    if (work.type === "load") {
      const started = performance.now();
      preference = work.preference;
      textDtype = work.textDtype ?? TEXT_DTYPE;
      env.allowLocalModels = false;
      // The validation harness can exercise the exact cached graphs on loopback.
      if (work.localModelMirror && self.location.hostname === "127.0.0.1") {
        env.remoteHost = self.location.origin;
      }
      // Transformers.js probes tokenizer metadata before passing revision options.
      env.remotePathTemplate = `{model}/resolve/${REVISION}/`;
      env.useBrowserCache = true;
      const wasm = env.backends.onnx.wasm;
      if (wasm) {
        const stem = work.runtime + "ort-wasm-simd-threaded.asyncify";
        wasm.wasmPaths = { mjs: stem + ".mjs", wasm: stem + ".wasm" };
        wasm.numThreads = 1;
        wasm.proxy = false;
      }
      const scope = work.scope ?? "both";
      if (scope === "both") await prepare(id, "vision");
      const { device, notice } = await prepare(id, scope === "vision" ? "vision" : "text");
      reply({ id, device, notice, loadMs: performance.now() - started });
      return;
    }
    const kind = work.type === "images" ? "vision" : "text";
    let placement = await prepare(id, kind);
    let vectors: Float32Array<ArrayBuffer>;
    try {
      vectors = await execute(work);
    } catch (error) {
      if (placement.device !== "webgpu") throw error;
      const notice = "WebGPU inference failed. Retrying locally with WASM.";
      reply({ id, notice });
      placement = await load(id, kind, "wasm", notice);
      vectors = await execute(work);
    }
    reply({ id, device: placement.device, vectors, notice: placement.notice }, [vectors.buffer]);
  } catch (error) {
    reply({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<Work & { id: number }>) => { void handle(data); };
