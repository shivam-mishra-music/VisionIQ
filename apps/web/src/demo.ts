import { DIMENSION, cosineScores, rankSegments, type Segment } from "./retrieval.ts";
import { INTERVAL } from "./protocol.ts";

const ROOT = "/demo/";
const REFERENCE_REVISION = "3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268";

type DemoClip = {
  id: string;
  title: string;
  duration: number;
  video: string;
  times: number[];
  previews: string[];
  vectors: string;
};

type Manifest = {
  version: number;
  model: string;
  revision: string;
  precision: string;
  dimension: number;
  interval: number;
  license: string;
  clips: DemoClip[];
};

export type DemoIndex = Omit<DemoClip, "vectors"> & { matrix: Float32Array<ArrayBuffer> };
export type DemoHit = Segment & { image: string; video: string; title: string };

function asset(name: string) {
  if (typeof name !== "string" || !/^[a-z0-9.-]+$/.test(name) || name.includes("..")) {
    throw new Error("Invalid demo asset path.");
  }
  return ROOT + name;
}

async function fetchAsset(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Could not open the demo library (${response.status}).`);
  return response;
}

export function validateManifest(value: Manifest) {
  if (
    value.version !== 1 || value.model !== "openai/clip-vit-base-patch32" ||
    value.revision !== REFERENCE_REVISION || value.precision !== "fp32" ||
    value.dimension !== DIMENSION || value.interval !== INTERVAL || value.license !== "CC0-1.0" ||
    !Array.isArray(value.clips) || !value.clips.length
  ) throw new Error("The demo library does not match this application's CLIP embedding space.");

  const ids = new Set<string>();
  for (const clip of value.clips) {
    if (
      typeof clip.id !== "string" || typeof clip.title !== "string" || ids.has(clip.id) ||
      !Number.isFinite(clip.duration) || clip.duration <= 0 ||
      !Array.isArray(clip.times) || !clip.times.length ||
      !Array.isArray(clip.previews) || clip.previews.length !== clip.times.length ||
      clip.times.some((time, i) => !Number.isFinite(time) || time < 0 || time >= clip.duration ||
        (i > 0 && time <= clip.times[i - 1]))
    ) throw new Error("Invalid demo clip metadata.");
    ids.add(clip.id);
    [clip.video, clip.vectors, ...clip.previews].forEach(asset);
  }
}

export async function loadDemo(signal: AbortSignal): Promise<DemoIndex[]> {
  const value: Manifest = await (await fetchAsset(ROOT + "manifest.json", signal)).json();
  validateManifest(value);
  return Promise.all(value.clips.map(async (clip) => {
    const bytes = await (await fetchAsset(asset(clip.vectors), signal)).arrayBuffer();
    if (bytes.byteLength !== clip.times.length * DIMENSION * 4) throw new Error("Invalid demo index length.");
    const data = new DataView(bytes);
    const matrix = Float32Array.from({ length: bytes.byteLength / 4 }, (_, i) => data.getFloat32(i * 4, true));
    for (let start = 0; start < matrix.length; start += DIMENSION) {
      let squared = 0;
      for (let i = start; i < start + DIMENSION; i++) squared += matrix[i] ** 2;
      if (!Number.isFinite(squared) || Math.abs(squared - 1) > 0.002) throw new Error("Invalid demo index vector.");
    }
    return { ...clip, video: asset(clip.video), previews: clip.previews.map(asset), matrix };
  }));
}

export function rankDemo(clips: DemoIndex[], query: Float32Array): DemoHit[] {
  return clips.flatMap((clip) => rankSegments(clip.times, clip.duration, cosineScores(clip.matrix, query))
    .map((hit) => ({ ...hit, title: clip.title, video: clip.video, image: clip.previews[hit.peakIndex] })))
    .sort((a, b) => b.similarity - a.similarity).slice(0, 5);
}
