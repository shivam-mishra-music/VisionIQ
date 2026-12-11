"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { clearIndexes, indexKey, readIndex, writeIndex, type VideoIndex } from "../src/cache";
import { loadDemo, rankDemo, type DemoIndex } from "../src/demo";
import { frameReader, seekFrame, waitForVideo } from "../src/media";
import { BATCH, INTERVAL, MAX_BYTES, MAX_SECONDS, TEXT_BYTES, VISION_BYTES, type Metrics, type Pixels, type Preference, type Reply } from "../src/protocol";
import { cosineScores, DIMENSION, rankSegments, type Segment } from "../src/retrieval";
import { WorkerClient } from "../src/worker-client";

type Source = { file: File; url: string };
type Hit = Segment & { image: string; video?: string; title?: string };
const seconds = (time: number) => {
  const minutes = Math.floor(time / 60);
  return `${String(minutes).padStart(2, "0")}:${(time - minutes * 60).toFixed(2).padStart(5, "0")}`;
};

export default function Page() {
  const [mode, setMode] = useState<"demo" | "custom">("demo");
  const [demo, setDemo] = useState<DemoIndex[]>();
  const [demoVideo, setDemoVideo] = useState<string>();
  const [source, setSource] = useState<Source>();
  const [preference, setPreference] = useState<Preference>("wasm");
  const [remember, setRemember] = useState(false);
  const [index, setIndex] = useState<VideoIndex>();
  const [status, setStatus] = useState("Try a search across two original animated clips.");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [metrics, setMetrics] = useState<Metrics>();
  const [latency, setLatency] = useState<number>();
  const player = useRef<HTMLVideoElement>(null);
  const worker = useRef<WorkerClient | undefined>(undefined);
  const active = useRef<AbortController | undefined>(undefined);
  const playbackEnd = useRef<number | undefined>(undefined);
  const queuedHit = useRef<Hit | undefined>(undefined);

  useEffect(() => () => { if (source) URL.revokeObjectURL(source.url); }, [source]);
  useEffect(() => () => { for (const hit of hits) if (hit.image.startsWith("blob:")) URL.revokeObjectURL(hit.image); }, [hits]);
  useEffect(() => () => { active.current?.abort(); worker.current?.close(); }, []);

  function cancel(message = "Cancelled. You can try again.") {
    active.current?.abort();
    active.current = undefined;
    worker.current?.close();
    worker.current = undefined;
    setBusy(false);
    setStatus(message);
  }

  function choose(file?: File) {
    if (active.current) cancel();
    setIndex(undefined);
    setMetrics(undefined);
    setLatency(undefined);
    setHits([]);
    setError("");
    playbackEnd.current = undefined;
    setSource(file ? { file, url: URL.createObjectURL(file) } : undefined);
    setStatus(file ? "Ready to index." : "Choose a local video to begin.");
  }

  function switchMode(next: "demo" | "custom") {
    if (active.current) cancel();
    player.current?.pause();
    playbackEnd.current = undefined;
    queuedHit.current = undefined;
    setHits([]);
    setError("");
    setLatency(undefined);
    setMode(next);
    setStatus(next === "demo" ? "Try a search across two original animated clips." : source ? "Ready for local analysis." : "Choose a local video to begin.");
  }

  function loadProgress(controller: AbortController, total: number) {
    const bytes = new Map<string, number>();
    return (reply: Reply) => {
      if (active.current !== controller) return;
      if (reply.notice) setStatus(reply.notice);
      if (reply.progress) {
        bytes.set(reply.progress.file, reply.progress.loaded);
        const loaded = [...bytes.values()].reduce((sum, value) => sum + value, 0);
        setStatus(`Loading CLIP · ${(loaded / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`);
      }
    };
  }

  function begin() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    return controller;
  }

  function finish(controller: AbortController, failure?: unknown) {
    if (active.current !== controller) return;
    active.current = undefined;
    setBusy(false);
    if (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setStatus("Operation failed.");
      worker.current?.close();
      worker.current = undefined;
    }
  }

  async function buildIndex() {
    if (!source || !player.current || active.current) return;
    const video = player.current;
    const controller = begin();
    const { signal } = controller;
    let note = "";
    let backendNote = "";
    try {
      video.pause();
      playbackEnd.current = undefined;
      setHits([]);
      setIndex(undefined);
      setMetrics(undefined);
      setLatency(undefined);
      setStatus("Checking video.");
      if (source.file.size > MAX_BYTES) throw new Error("Choose a video smaller than 256 MiB.");
      await waitForVideo(video, signal);
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0 || duration > MAX_SECONDS) {
        throw new Error("Choose a video with a known duration of up to 3 minutes.");
      }
      if (video.videoWidth * video.videoHeight > 3840 * 2160) throw new Error("Choose a video no larger than 4K.");
      let cached: VideoIndex | undefined;
      let key: string | undefined;
      if (remember) {
        setStatus("Checking the local index cache.");
        try {
          key = await indexKey(source.file, signal);
          cached = await readIndex(key);
        } catch {
          note = " Local storage is unavailable.";
        }
      }
      signal.throwIfAborted();
      if (cached) {
        setIndex(cached);
        setMetrics({ loadMs: 0, decodeMs: 0, embeddingMs: 0, indexMs: 0, cacheHit: true });
        setStatus(`Cached index · ${cached.times.length} frames.${note}`);
        finish(controller);
        return;
      }
      const client = worker.current ??= new WorkerClient();
      const onProgress = loadProgress(controller, VISION_BYTES);
      setStatus("Loading CLIP vision encoder.");
      const modelStart = performance.now();
      const model = await client.call({ type: "load", scope: "vision", preference, runtime: new URL("/runtime/", location.href).href }, onProgress);
      const loadMs = performance.now() - modelStart;
      if (model.notice) backendNote = " " + model.notice;
      signal.throwIfAborted();
      let device = model.device!;
      const start = performance.now();
      const times: number[] = [];
      const previews: Blob[] = [];
      const chunks: Float32Array<ArrayBuffer>[] = [];
      let frames: Pixels[] = [];
      let decodeMs = 0;
      let embeddingMs = 0;
      const read = frameReader(video);
      for (let bucket = 0; bucket < duration; bucket += INTERVAL) {
        signal.throwIfAborted();
        setStatus(`Indexing · ${Math.floor(bucket / INTERVAL) + 1} / ${Math.ceil(duration / INTERVAL)} frames · ${device}`);
        const started = performance.now();
        // Move slightly into the intended boundary to make the decoder submit a frame at t=0.
        const target = Math.min(bucket + 0.001, duration - 0.000001);
        const time = await seekFrame(video, target, signal);
        if (time >= 0 && time < duration && time > (times.at(-1) ?? -1)) {
          const { pixels, preview } = await read();
          frames.push(pixels);
          previews.push(preview);
          times.push(time);
        }
        decodeMs += performance.now() - started;
        if (frames.length === BATCH || (frames.length && bucket + INTERVAL >= duration)) {
          const started = performance.now();
          const encoded = await client.call({ type: "images", frames }, onProgress, frames.map((frame) => frame.rgba.buffer));
          chunks.push(encoded.vectors!);
          device = encoded.device!;
          if (encoded.notice) backendNote = " " + encoded.notice;
          frames = [];
          embeddingMs += performance.now() - started;
        }
      }
      signal.throwIfAborted();
      if (!times.length) throw new Error("No video frames could be sampled.");
      const vectors = new Float32Array(times.length * DIMENSION);
      let offset = 0;
      for (const chunk of chunks) {
        vectors.set(chunk, offset);
        offset += chunk.length;
      }
      if (offset !== vectors.length) throw new Error("The index has mismatched timestamps and embeddings.");
      const nextIndex = { duration, times, previews, vectors, device };
      const indexMs = performance.now() - start;
      if (key) {
        try {
          await writeIndex(key, nextIndex, signal);
        } catch {
          note = " The index could not be saved locally.";
        }
      }
      signal.throwIfAborted();
      setIndex(nextIndex);
      setMetrics({ loadMs, decodeMs, embeddingMs, indexMs, cacheHit: false });
      setStatus(`Indexed ${times.length} frames · ${device}.${backendNote}${note}`);
      video.currentTime = 0;
      finish(controller);
    } catch (failure) {
      finish(controller, failure);
    }
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    if ((mode === "custom" && !index) || !query.trim() || active.current) return;
    const controller = begin();
    setStatus("Loading CLIP text encoder.");
    try {
      const library = mode === "demo" ? demo ?? await loadDemo(controller.signal) : undefined;
      if (library && !demo) setDemo(library);
      controller.signal.throwIfAborted();
      const client = worker.current ??= new WorkerClient();
      const onProgress = loadProgress(controller, TEXT_BYTES);
      await client.call({ type: "load", scope: "text", preference, runtime: new URL("/runtime/", location.href).href }, onProgress);
      setStatus("Searching.");
      const started = performance.now();
      const response = await client.call({ type: "text", query: query.trim() }, onProgress);
      controller.signal.throwIfAborted();
      const vector = response.vectors!;
      const ranked = library ? rankDemo(library, vector) : rankSegments(index!.times, index!.duration, cosineScores(index!.vectors, vector))
        .map((segment) => ({ ...segment, image: URL.createObjectURL(index!.previews[segment.peakIndex]) }));
      const elapsed = performance.now() - started;
      setHits(ranked);
      setLatency(elapsed);
      setStatus(`${ranked.length} intervals · ${response.device}.${response.notice ? " " + response.notice : ""}`);
      finish(controller);
    } catch (failure) {
      finish(controller, failure);
    }
  }

  function playLoaded(hit: Hit) {
    if (!player.current) return;
    playbackEnd.current = hit.end;
    player.current.currentTime = hit.start;
    void player.current.play().catch(() => setStatus("Press Play to start the selected interval."));
  }

  function play(hit: Hit) {
    if (hit.video && hit.video !== demoVideo) {
      queuedHit.current = hit;
      setDemoVideo(hit.video);
    } else {
      playLoaded(hit);
    }
  }

  const videoUrl = mode === "demo" ? demoVideo : source?.url;
  return (
    <main>
      <header>
        <h1>VisionIQ</h1>
        <p>Describe a scene to find it in video.</p>
      </header>
      <section aria-label="Video and indexing controls">
        <div className="actions" aria-label="Search mode">
          <button type="button" aria-pressed={mode === "demo"} onClick={() => switchMode("demo")}>Instant demo</button>
          <button type="button" aria-pressed={mode === "custom"} onClick={() => switchMode("custom")}>Local video analysis</button>
        </div>
        {mode === "custom" && <label>Local video <input type="file" accept="video/*,.mp4,.mov,.webm,.m4v" onChange={(event) => choose(event.target.files?.[0])} /></label>}
        <label>Inference backend
          <select value={preference} disabled={busy} onChange={(event) => {
            worker.current?.close();
            worker.current = undefined;
            setPreference(event.target.value as Preference);
          }}>
            <option value="auto">Automatic</option><option value="wasm">WASM</option><option value="webgpu">WebGPU</option>
          </select>
        </label>
        {mode === "custom" && <div className="actions">
          <label><input type="checkbox" checked={remember} disabled={busy} onChange={(event) => setRemember(event.target.checked)} /> Remember the index on this browser</label>
          <button type="button" disabled={busy} onClick={() => {
            void clearIndexes().then(() => setStatus("Saved indexes cleared."), () => setError("Could not clear local indexes."));
          }}>Clear saved indexes</button>
        </div>}
        {videoUrl && <video key={videoUrl} ref={player} src={videoUrl} controls={!busy} preload="auto" playsInline onLoadedMetadata={() => {
          const hit = queuedHit.current;
          if (hit?.video === videoUrl) {
            queuedHit.current = undefined;
            playLoaded(hit);
          }
        }} onTimeUpdate={() => {
          if (player.current && playbackEnd.current !== undefined && player.current.currentTime >= playbackEnd.current) {
            player.current.pause();
            playbackEnd.current = undefined;
          }
        }} />}
        <div className="actions">
          {mode === "custom" && <button type="button" disabled={!source || busy} onClick={() => void buildIndex()}>Index video</button>}
          <button type="button" disabled={!busy} onClick={() => cancel()}>Cancel</button>
        </div>
        <p className="hint">{mode === "demo" ? `The library is pre-indexed. First search downloads about ${Math.round(TEXT_BYTES / 1e6)} MB of text model data plus the runtime.` : "The first index loads the vision model. The first search loads the text model."} Queries and local videos stay on this device.</p>
        <p role="status">{status}</p>
        {error && <p role="alert">{error}</p>}
        {(metrics || latency !== undefined) && <output data-testid="metrics" className="metrics">{JSON.stringify({ ...metrics, frames: index?.times.length, device: index?.device, latency })}</output>}
      </section>
      <section aria-label="Semantic search">
        <form onSubmit={(event) => void search(event)}>
          <label htmlFor="query">Describe a scene</label>
          <div className="actions">
            <input id="query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="A person playing guitar" />
            <button disabled={(mode === "custom" && !index) || !query.trim() || busy}>Search</button>
          </div>
        </form>
        {hits.length > 0 && <ol aria-label="Ranked intervals">{hits.map((hit) => (
          <li key={`${hit.video ?? "local"}:${hit.peakIndex}`}>
            <button type="button" className="result" disabled={busy} onClick={() => play(hit)}>
              {/* Blob URLs remain local and need no server-side image optimization. */}
              <img src={hit.image} alt="" />
              <span><strong>{hit.title && hit.title + " · "}{seconds(hit.start)}–{seconds(hit.end)}</strong>
                <span>Best frame {seconds(hit.peakTime)} · cosine {hit.similarity.toFixed(4)}</span>
              </span>
              <span>Play</span>
            </button>
          </li>
        ))}</ol>}
      </section>
    </main>
  );
}
