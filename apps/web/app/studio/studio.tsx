"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { clearIndexes, indexKey, readIndex, writeIndex, type VideoIndex } from "../../src/cache";
import { loadDemo, rankDemo, type DemoIndex } from "../../src/demo";
import { frameReader, seekFrame, waitForVideo } from "../../src/media";
import { BATCH, INTERVAL, MAX_BYTES, MAX_SECONDS, TEXT_BYTES, VISION_BYTES, type Metrics, type Pixels, type Preference, type Reply } from "../../src/protocol";
import { cosineScores, DIMENSION, rankSegments, type Segment } from "../../src/retrieval";
import { WorkerClient } from "../../src/worker-client";
import demoLibrary from "../../public/demo/manifest.json";
import { timecode, VideoPlayer } from "../video-player";

type Source = { file: File; url: string };
type Hit = Segment & { image: string; video?: string; title?: string };
type Progress = { value: number; max: number; label: string };
const demoClips = demoLibrary.clips.map((clip) => ({ ...clip, url: `/demo/${clip.video}` }));
const examples = [
  { label: "Playing guitar", query: "A person strumming an acoustic guitar" },
  { label: "Yellow sunflower", query: "A yellow sunflower with a dark center" },
  { label: "Riding a bicycle", query: "A person pedaling a bicycle" },
];
const textDownload = Math.round(TEXT_BYTES / 1e6);
const visionDownload = Math.round(VISION_BYTES / 1e6);

export default function Studio() {
  const [mode, setMode] = useState<"demo" | "custom">("demo");
  const [demo, setDemo] = useState<DemoIndex[]>();
  const [demoVideo, setDemoVideo] = useState(demoClips[0].url);
  const [source, setSource] = useState<Source>();
  const [preference, setPreference] = useState<Preference>("wasm");
  const [remember, setRemember] = useState(false);
  const [interval, setInterval] = useState(INTERVAL);
  const [dragging, setDragging] = useState(false);
  const [index, setIndex] = useState<VideoIndex>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress>();
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState<Hit>();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [metrics, setMetrics] = useState<Metrics>();
  const [latency, setLatency] = useState<number>();
  const player = useRef<HTMLVideoElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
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
    setProgress(undefined);
    setStatus(message);
  }

  function choose(file?: File) {
    if (!file) return;
    if (active.current) cancel();
    resetResults();
    setIndex(undefined);
    setMetrics(undefined);
    setError("");
    setSource({ file, url: URL.createObjectURL(file) });
    setStatus("Video selected. Ready to index.");
  }

  function resetResults() {
    setHits([]);
    setSelected(undefined);
    setSearched(false);
    setLatency(undefined);
    playbackEnd.current = undefined;
    queuedHit.current = undefined;
  }

  function switchMode(next: "demo" | "custom") {
    if (active.current) cancel();
    player.current?.pause();
    resetResults();
    setError("");
    setMode(next);
    setStatus(next === "demo" ? "" : index ? "Index ready. Describe a scene to search." : source ? "Video selected. Ready to index." : "");
  }

  function loadProgress(controller: AbortController, total: number) {
    const bytes = new Map<string, number>();
    return (reply: Reply) => {
      if (active.current !== controller) return;
      if (reply.notice) setStatus(reply.notice);
      if (reply.progress) {
        bytes.set(reply.progress.file, reply.progress.loaded);
        const loaded = [...bytes.values()].reduce((sum, value) => sum + value, 0);
        setProgress({
          value: Math.min(loaded, total), max: total,
          label: `${(Math.min(loaded, total) / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB`,
        });
      }
    };
  }

  function begin() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setProgress(undefined);
    setError("");
    return controller;
  }

  function finish(controller: AbortController, failure?: unknown) {
    if (active.current !== controller) return;
    active.current = undefined;
    setBusy(false);
    setProgress(undefined);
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
      resetResults();
      setIndex(undefined);
      setMetrics(undefined);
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
          key = await indexKey(source.file, signal, interval);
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
      const steps = Math.ceil(duration / interval);
      setStatus("Indexing video on this device.");
      const start = performance.now();
      const times: number[] = [];
      const previews: Blob[] = [];
      const chunks: Float32Array<ArrayBuffer>[] = [];
      let frames: Pixels[] = [];
      let decodeMs = 0;
      let embeddingMs = 0;
      const read = frameReader(video);
      for (let step = 0; step < steps; step++) {
        signal.throwIfAborted();
        const bucket = step * interval;
        setProgress({ value: step, max: steps, label: `${step} / ${steps} samples · ${device.toUpperCase()}` });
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
        if (frames.length === BATCH || (frames.length && step + 1 >= steps)) {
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
      setProgress({ value: steps, max: steps, label: `${steps} / ${steps} samples` });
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

  function search(event: FormEvent) {
    event.preventDefault();
    void searchFor(query, mode);
  }

  async function searchFor(description: string, searchMode: "demo" | "custom") {
    if ((searchMode === "custom" && !index) || !description.trim() || active.current) return;
    const controller = begin();
    resetResults();
    setStatus("Loading CLIP text encoder.");
    try {
      const library = searchMode === "demo" ? demo ?? await loadDemo(controller.signal) : undefined;
      if (library && !demo) setDemo(library);
      controller.signal.throwIfAborted();
      const client = worker.current ??= new WorkerClient();
      const onProgress = loadProgress(controller, TEXT_BYTES);
      await client.call({ type: "load", scope: "text", preference, runtime: new URL("/runtime/", location.href).href }, onProgress);
      setProgress(undefined);
      setStatus("Searching visual embeddings.");
      const started = performance.now();
      const response = await client.call({ type: "text", query: description.trim() }, onProgress);
      controller.signal.throwIfAborted();
      const vector = response.vectors!;
      const ranked = library ? rankDemo(library, vector) : rankSegments(index!.times, index!.duration, cosineScores(index!.vectors, vector), 5, interval)
        .map((segment) => ({ ...segment, image: URL.createObjectURL(index!.previews[segment.peakIndex]) }));
      const elapsed = performance.now() - started;
      setHits(ranked);
      setSearched(true);
      setLatency(elapsed);
      setStatus(`${ranked.length} ${ranked.length === 1 ? "interval" : "intervals"} · ${response.device?.toUpperCase()}.${response.notice ? " " + response.notice : ""}`);
      finish(controller);
    } catch (failure) {
      finish(controller, failure);
    }
  }

  function playLoaded(hit: Hit) {
    const video = player.current;
    if (!video) return;
    playbackEnd.current = hit.end;
    video.currentTime = hit.peakTime;
    void video.play().catch(() => {
      if (player.current === video) setStatus("Press Play to start the selected interval.");
    });
  }

  function play(hit: Hit) {
    setSelected(hit);
    if (hit.video && hit.video !== demoVideo) {
      queuedHit.current = hit;
      setDemoVideo(hit.video);
    } else {
      playLoaded(hit);
    }
  }

  const videoUrl = mode === "demo" ? demoVideo : source?.url;
  const videoTitle = mode === "demo" ? demoClips.find((clip) => clip.url === demoVideo)?.title ?? "Demo clip" : source?.file.name ?? "Local video";
  const markers = hits.flatMap((hit, index) => hit.video && hit.video !== videoUrl ? [] : [{
    hit, rank: index + 1, active: selected === hit, activate: () => play(hit),
  }]);

  return (
    <main id="content" className="studio-route">

      <section id="workspace" className="workspace shell" aria-labelledby="workspace-title">
        <div className="section-heading workspace-heading">
          <div><p className="eyebrow">Video intelligence</p><h1 id="workspace-title">AI Studio<span>.</span></h1></div>
          <span className="local-note"><span className="signal" /> On-device inference</span>
        </div>
        <div className="studio" data-mode={mode}>
          <div className="studio-toolbar">
            <div className="mode-switch" aria-label="Search mode">
              <button type="button" aria-pressed={mode === "demo"} onClick={() => switchMode("demo")}>Instant demo</button>
              <button type="button" aria-pressed={mode === "custom"} onClick={() => switchMode("custom")}>Local video analysis</button>
            </div>
            <details className="settings" onKeyDown={(event) => {
              if (event.key !== "Escape" || !event.currentTarget.open) return;
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }}>
              <summary>Advanced settings</summary>
              <div className="settings-panel">
                <label className="setting-row">Inference backend
                  <select value={preference} disabled={busy} onChange={(event) => {
                    worker.current?.close();
                    worker.current = undefined;
                    setPreference(event.target.value as Preference);
                  }}>
                    <option value="auto">Automatic</option><option value="wasm">WASM</option><option value="webgpu">WebGPU</option>
                  </select>
                </label>
                <label className="setting-row">Sampling interval
                  <select value={interval} disabled={busy || mode === "demo"} onChange={(event) => {
                    setInterval(Number(event.target.value));
                    if (index) {
                      setIndex(undefined);
                      setMetrics(undefined);
                      resetResults();
                      setStatus("Sampling changed. Index the video to apply it.");
                    }
                  }}>
                    <option value="0.5">0.5 seconds</option><option value="1">1 second</option>
                    <option value="2">2 seconds</option><option value="5">5 seconds</option>
                  </select>
                </label>
                <p>{mode === "demo" ? "The demo uses a prebuilt one-second index." : "A shorter interval samples more frames and takes longer to index."}</p>
                <label className="checkbox-row"><input type="checkbox" checked={remember} disabled={busy} onChange={(event) => setRemember(event.target.checked)} /> Remember the index on this browser</label>
                <button type="button" className="button secondary small-button" disabled={busy} onClick={() => {
                  void clearIndexes().then(() => setStatus("Saved indexes cleared."), () => setError("Could not clear local indexes."));
                }}>Clear saved indexes</button>
              </div>
            </details>
          </div>
          <div className="studio-body">
            <div className="player-panel">
              <div className="source-bar">
                <div className="source-title"><span className="film-icon small-film" aria-hidden="true" /><strong title={videoTitle}>{videoTitle}</strong></div>
                {mode === "custom" && source && <span className="file-size">{(source.file.size / 1024 ** 2).toFixed(1)} MiB</span>}
              </div>
              {mode === "custom" && <div className="local-controls">
                <label
                  className={`dropzone${dragging ? " is-dragging" : ""}`}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => { event.preventDefault(); setDragging(false); choose(event.dataTransfer.files[0]); }}
                >
                  <input className="sr-only" aria-label="Local video" type="file" accept="video/*,.mp4,.mov,.webm,.m4v" onChange={(event) => {
                    choose(event.target.files?.[0]);
                    event.target.value = "";
                  }} />
                  <span className="drop-icon" aria-hidden="true">↑</span>
                  <span><strong>{source ? "Replace video" : "Choose or drop a video"}</strong><small>Up to 3 minutes and 256 MiB</small></span>
                </label>
                <button type="button" className="button primary small-button" disabled={!source || busy} onClick={() => void buildIndex()}>{index ? "Index video again" : "Index video"}</button>
              </div>}
              <VideoPlayer
                key={videoUrl ?? "empty"} player={player} url={videoUrl} title={videoTitle} markers={markers}
                pausedForWork={busy && mode === "custom" && !index}
                onSeek={() => { playbackEnd.current = undefined; }}
                onMetadata={() => {
                  const hit = queuedHit.current;
                  if (hit && hit.video === videoUrl) {
                    queuedHit.current = undefined;
                    playLoaded(hit);
                  }
                }}
                onTime={() => {
                  if (player.current && playbackEnd.current !== undefined && player.current.currentTime >= playbackEnd.current) {
                    player.current.pause();
                    playbackEnd.current = undefined;
                  }
                }}
              />
              {mode === "demo" && <div className="library">
                <h2>Video library</h2>
                <div>{demoClips.map((clip) => <button key={clip.id} type="button" aria-pressed={clip.url === demoVideo}
                  onClick={() => {
                    if (clip.url === demoVideo) return;
                    playbackEnd.current = undefined;
                    queuedHit.current = undefined;
                    setSelected(undefined);
                    setDemoVideo(clip.url);
                  }}>
                  <img src={`/demo/${clip.previews[0]}`} alt="" width="60" height="34" />
                  <span>{clip.title}<small>{timecode(clip.duration, false)} · Pre-indexed</small></span>
                </button>)}</div>
              </div>}
            </div>

            <div className="search-panel">
              <form onSubmit={search}>
                <label htmlFor="query">Describe a scene</label>
                <div className="search-input">
                  <span className="search-icon" aria-hidden="true" />
                  <input ref={queryInput} id="query" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="A person playing guitar" />
                  <button className="button primary small-button" disabled={(mode === "custom" && !index) || !query.trim() || busy}>Search</button>
                </div>
              </form>
              {mode === "demo" && <div className="suggestions" aria-label="Example queries">
                {examples.map((example) => <button className="query-chip" key={example.label} type="button" onClick={() => {
                  setQuery(example.query);
                  queryInput.current?.focus();
                }}>{example.label}</button>)}
              </div>}
              <p className="download-note">{mode === "demo" ? `First search loads ~${textDownload} MB of text weights plus ~27 MB of runtime.` : `First index loads ~${visionDownload} MB of vision weights. First search loads ~${textDownload} MB of text weights, with ~27 MB of shared runtime.`}</p>
              {(status || busy) && <div className="operation">
                <div className="status-line"><p role="status">{status}</p>{busy && <button className="text-button" type="button" onClick={() => cancel()}>Cancel</button>}</div>
                {busy && <div className="progress-line">
                  <progress aria-label={progress ? "Operation progress" : "Operation in progress"} value={progress?.value} max={progress?.max} />
                  {progress && <span>{progress.label}</span>}
                </div>}
              </div>}
              {error && <p className="error-message" role="alert">{error}</p>}
              {(metrics || latency !== undefined) && <output data-testid="metrics" hidden>{JSON.stringify({ ...metrics, frames: index?.times.length, device: index?.device, latency })}</output>}
            </div>

            <div className="results-panel" aria-busy={busy}>
              <div className="results-heading"><h3>Ranked matches</h3><span>{hits.length ? `${hits.length} ${hits.length === 1 ? "interval" : "intervals"}` : ""}</span></div>
              {hits.length > 0 ? (
                <ol className="result-list" aria-label="Ranked intervals">
                  {hits.map((hit, index) => <li key={`${hit.video ?? "local"}:${hit.peakIndex}`}>
                    <button type="button" className="result" aria-pressed={selected === hit} disabled={busy} onClick={() => play(hit)}>
                      <span className="result-rank">{String(index + 1).padStart(2, "0")}</span>
                      <img src={hit.image} alt="" />
                      <span className="result-copy">
                        <strong>{timecode(hit.start)}–{timecode(hit.end)}</strong>
                        <span>{hit.title ?? "Local video"} · {(hit.end - hit.start).toFixed(2)} s</span>
                        <span className="cosine">Cosine {hit.similarity.toFixed(4)}</span>
                      </span>
                      <span className="result-arrow" aria-hidden="true">↗</span>
                    </button>
                  </li>)}
                </ol>
              ) : <div className={`no-results${busy ? " no-results-busy" : ""}`}><span className="empty-symbol" aria-hidden="true"><span className="search-icon" /></span><strong>{busy ? "Working on it" : searched ? "No intervals returned" : "No results yet"}</strong>
                <p>{busy ? "Matching intervals will appear here." : searched ? "Try a more specific visual description." : mode === "custom" && !index ? "Index a local video to make it searchable." : "Describe a scene to find matching intervals."}</p>
              </div>}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
