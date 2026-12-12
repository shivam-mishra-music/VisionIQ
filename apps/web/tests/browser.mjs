import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { mkdir, readFile, stat, writeFile, readdir } from "node:fs/promises";
import http from "node:http";
import { basename, extname, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { MODEL, REVISION } from "../src/protocol.ts";
import { cosineScores, rankFrames, rankSegments } from "../src/retrieval.ts";

const [video, referencePath, destination, device = "wasm", fixtures] = process.argv.slice(2);
assert(video && referencePath && destination, "Usage: browser.mjs VIDEO PHASE2_JSON OUTPUT_DIR [wasm|webgpu] [FIXTURES_DIR]");
const reference = JSON.parse(await readFile(referencePath, "utf8"));
const queries = Object.keys(reference.queries);
const root = resolve("out");
const mirror = process.env.VISIONIQ_MODEL_MIRROR && resolve(process.env.VISIONIQ_MODEL_MIRROR);
const modelPrefix = `/${MODEL}/resolve/${REVISION}/`;
await mkdir(destination, { recursive: true, mode: 0o700 });
const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".css": "text/css", ".svg": "image/svg+xml", ".txt": "text/plain", ".json": "application/json", ".mp4": "video/mp4", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const base = mirror && pathname.startsWith(modelPrefix) ? mirror : root;
    const relative = base === mirror ? pathname.slice(modelPrefix.length) : `.${pathname}`;
    const file = resolve(base, relative.endsWith("/") ? relative + "index.html" : relative);
    if (!file.startsWith(base + sep)) throw new Error("outside export");
    const info = await stat(file);
    if (!info.isFile()) throw new Error("missing");
    response.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream", "Content-Length": info.size });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.VISIONIQ_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: process.env.VISIONIQ_HEADED !== "1",
    args: process.env.VISIONIQ_DISABLE_GPU === "1"
      ? ["--disable-gpu", "--disable-features=WebGPU,UnsafeWebGPU"]
      : ["--enable-unsafe-webgpu"],
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const requests = [];
  const messages = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    requests.push({ host: url.hostname, method: request.method(), path: url.pathname });
  });
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") messages.push(message.text());
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  await page.addInitScript((useMirror) => {
    const NativeWorker = window.Worker;
    window.probe = { results: [], samples: [], loaded: {}, workers: [], progress: [] };
    new MutationObserver(() => {
      const label = document.querySelector(".progress-line span")?.textContent;
      if (label && window.probe.progress.at(-1) !== label) window.probe.progress.push(label);
    }).observe(document, { subtree: true, childList: true, characterData: true });
    window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        window.probe.workers.push(this);
        this.addEventListener("message", ({ data }) => {
          if (data.progress) window.probe.loaded[data.progress.file] = data.progress.loaded;
          else if (data.id && (data.device || data.error || data.notice)) {
            window.probe.results.push({ ...data, vectors: data.vectors && Array.from(data.vectors) });
          }
        });
      }
      postMessage(message, ...args) {
        super.postMessage(message.type === "load" && useMirror ? { ...message, localModelMirror: true } : message, ...args);
      }
    };
    const callback = HTMLVideoElement.prototype.requestVideoFrameCallback;
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (handler) {
      return callback.call(this, (time, metadata) => {
        window.probe.samples.push(metadata.mediaTime);
        handler(time, metadata);
      });
    };
  }, Boolean(mirror));
  await page.goto(url + "/studio/");
  const adapter = await page.evaluate(async () => {
    const gpu = await navigator.gpu?.requestAdapter().catch(() => null);
    return gpu ? { vendor: gpu.info.vendor, architecture: gpu.info.architecture, fallback: gpu.info.isFallbackAdapter } : null;
  });
  const setup = async () => {
    await page.goto(url + "/studio/");
    await page.getByRole("button", { name: "Local video analysis", exact: true }).click();
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByLabel("Inference backend").selectOption(device);
    await page.getByLabel("Remember the index on this browser").check();
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByLabel("Local video").setInputFiles(video);
  };
  const startIndex = async () => {
    await page.getByRole("button", { name: "Index video" }).click();
    const state = await page.waitForFunction(() => {
      const problem = document.querySelector('section [role="alert"]')?.textContent;
      const metrics = document.querySelector('[data-testid="metrics"]')?.textContent;
      return problem ? { problem } : metrics ? { metrics: JSON.parse(metrics) } : false;
    }, undefined, { timeout: 300_000 });
    const result = await state.jsonValue();
    if (result.problem) throw new Error(result.problem);
    return result.metrics;
  };
  const runQuery = async (query) => {
    const before = await page.evaluate(() => window.probe.results.length);
    await page.getByLabel("Describe a scene").fill(query);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.waitForFunction((count) => window.probe.results.slice(count).some((row) => row.vectors || row.error), before);
    await page.getByRole("button", { name: "Search", exact: true }).waitFor();
    await page.waitForFunction(() => !document.querySelector('form button').disabled);
    return page.evaluate((count) => {
      const result = window.probe.results.slice(count).find((row) => row.vectors || row.error);
      if (result.error) throw Error(result.error);
      return { vector: result.vectors, device: result.device, latency: JSON.parse(document.querySelector('[data-testid="metrics"]').textContent).latency };
    }, before);
  };
  await setup();
  const cold = await startIndex();
  console.log(`Chrome ${browser.version()} ${device} cold index`, cold);
  const initial = await page.evaluate(() => ({
    times: window.probe.samples, loaded: window.probe.loaded, results: window.probe.results, duration: document.querySelector("video").duration,
  }));
  const times = initial.times.filter((time, i, items) => i === 0 || time > items[i - 1]);
  const matrix = Float32Array.from(initial.results.flatMap((reply) => reply.vectors || []));
  assert.equal(matrix.length, cold.frames * 512);
  assert.equal(times.length, cold.frames);
  const progress = await page.evaluate(() => window.probe.progress);
  assert(progress.some((label) => label.endsWith("MB")), "Expected model loading progress.");
  assert(progress.some((label) => label.includes("samples")), "Expected indexing progress.");
  const results = {};
  for (const query of [...queries, ...queries.slice(0, 7)]) {
    const response = await runQuery(query);
    const scores = cosineScores(matrix, Float32Array.from(response.vector));
    const frameHits = rankFrames(scores).slice(0, 5).map((index) => ({ time: times[index], score: scores[index] }));
    const groupHits = rankSegments(times, initial.duration, scores);
    const previous = results[query];
    if (previous) previous.latencies.push(response.latency);
    else results[query] = { frameHits, groupHits, scores: [...scores], vector: response.vector, latencies: [response.latency], device: response.device };
  }
  assert(await page.getByRole("list", { name: "Ranked intervals" }).getByRole("button").count() > 0);
  await page.getByRole("list", { name: "Ranked intervals" }).getByRole("button").first().click();
  await page.waitForFunction((peak) => {
    const video = document.querySelector("video");
    return video && !video.seeking && Math.abs(video.currentTime - peak) < 0.5;
  }, results[queries.slice(0, 7).at(-1)].groupHits[0].peakTime);
  assert(await page.getByRole("button", { name: /^Play match/ }).count() > 0);
  await page.getByRole("slider", { name: "Seek video" }).focus();
  await page.keyboard.press("Home");
  await page.waitForFunction(() => Number(document.querySelector('input[type="range"]').value) < 1);
  const matched = [];
  if (fixtures) {
    for (const file of (await readdir(fixtures)).filter((name) => name.endsWith(".png")).sort()) {
      const data = (await readFile(resolve(fixtures, file))).toString("base64");
      const result = await page.evaluate(async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const worker = window.probe.workers.at(-1);
        const id = -1;
        return new Promise((resolve, reject) => {
          const receive = ({ data }) => {
            if (data.id !== id || (!data.vectors && !data.error)) return;
            worker.removeEventListener("message", receive);
            if (data.error) reject(Error(data.error)); else resolve(Array.from(data.vectors));
          };
          worker.addEventListener("message", receive);
          worker.postMessage({ id, type: "images", frames: [{ rgba: image.data, width: canvas.width, height: canvas.height }] }, [image.data.buffer]);
        });
      }, data);
      matched.push({ time: Number(basename(file, ".png")), vector: result });
    }
  }
  const coldRequests = requests.slice();
  await setup();
  const warm = await startIndex();
  assert(warm.cacheHit && warm.decodeMs === 0 && warm.embeddingMs === 0);
  const cachedQuery = await runQuery(queries[0]);
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByRole("button", { name: "Clear saved indexes" }).click();
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByText("Saved indexes cleared.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Index video" }).click();
  await page.getByText("Indexing video on this device.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByText("Cancelled.", { exact: false }).waitFor();
  assert.equal(await page.locator("progress").count(), 0);
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByLabel("Sampling interval").selectOption("2");
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByLabel("Local video").setInputFiles(resolve("out/demo/park.mp4"));
  assert.equal(await page.getByRole("list", { name: "Ranked intervals" }).count(), 0);
  const replacement = await startIndex();
  assert.equal(replacement.frames, 9);
  assert.equal(replacement.cacheHit, false);
  // Change the interval on the same file to confirm that cache keys cannot be shared.
  await page.getByText("Advanced settings", { exact: true }).click();
  await page.getByLabel("Sampling interval").selectOption("5");
  await page.getByText("Advanced settings", { exact: true }).click();
  const resampled = await startIndex();
  assert.equal(resampled.frames, 4);
  assert.equal(resampled.cacheHit, false);
  await page.getByLabel("Local video").setInputFiles({ name: "broken.mp4", mimeType: "video/mp4", buffer: Buffer.from("invalid media") });
  await page.getByRole("button", { name: "Index video" }).click();
  await page.locator('section [role="alert"]').waitFor();
  assert.equal(await page.getByRole("list", { name: "Ranked intervals" }).count(), 0);
  const report = { browser: browser.version(), adapter, requested: device, cold, warm, cachedQuery, replacement, resampled, progress, times, loaded: initial.loaded, results, matrix: [...matrix], matched, coldRequests, requests, messages };
  await writeFile(resolve(destination, `${device}.json`), JSON.stringify(report));
  console.log("Warm", warm, "cached query", cachedQuery.latency, "matched frames", matched.length);
  const unexpected = requests.filter(({ host, method }) => (
    !["GET", "HEAD"].includes(method) ||
    !(host === "127.0.0.1" || host === "huggingface.co" || host.endsWith(".hf.co"))
  ));
  assert.deepEqual(unexpected, []);
} finally {
  await browser?.close();
  await new Promise((ok) => server.close(ok));
}
