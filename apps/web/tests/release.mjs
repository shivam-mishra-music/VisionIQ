import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import http from "node:http";
import { extname, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { MODEL, REVISION } from "../src/protocol.ts";

const [mirror, textJson, output, ...configurations] = process.argv.slice(2);
assert(mirror && textJson && output, "Usage: release.mjs MODEL_CACHE TEXT_FIXTURE OUTPUT [wasm:int8 wasm:fp32 ...]");
const { text } = JSON.parse(await readFile(textJson, "utf8"));
const queries = Object.keys(text);
const root = resolve("out");
const models = resolve(mirror);
const modelPrefix = `/${MODEL}/resolve/${REVISION}/`;
const types = {
  ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".wasm": "application/wasm", ".mp4": "video/mp4", ".jpg": "image/jpeg",
};
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const base = url.pathname.startsWith(modelPrefix) ? models : root;
    const relative = base === models ? url.pathname.slice(modelPrefix.length) : `.${url.pathname}`;
    const path = resolve(base, relative === "./" ? "index.html" : relative);
    if (!path.startsWith(base + sep)) throw new Error("outside export");
    const size = (await stat(path)).size;
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(size - 1, Number(range[2])) : size - 1;
    response.writeHead(range ? 206 : 200, {
      "Content-Type": types[extname(path)] ?? "application/octet-stream",
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    });
    createReadStream(path, { start, end }).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const origin = `http://127.0.0.1:${server.address().port}`;

async function rss(cdp) {
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const pids = processInfo.map((process) => process.id).join(",");
  if (!pids) return 0;
  return execFileSync("ps", ["-o", "rss=", "-p", pids], { encoding: "utf8" })
    .trim().split(/\s+/).reduce((total, value) => total + Number(value) / 1024, 0);
}

async function run(device, dtype) {
  const browser = await chromium.launch({
    executablePath: process.env.VISIONIQ_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--enable-unsafe-webgpu"],
  });
  let sampler;
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const observed = [];
    const errors = [];
    page.on("console", (entry) => { if (entry.type() === "error") errors.push(entry.text()); });
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      observed.push({ host: url.host, pathname: url.pathname, method: route.request().method() });
      if (url.origin === origin) return route.continue();
      return route.abort("blockedbyclient");
    });
    await page.addInitScript((precision) => {
      const Native = window.Worker;
      window.bench = { replies: [], calls: [], loaded: {}, worker: null, heartbeats: 0 };
      setInterval(() => window.bench.heartbeats++, 25);
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args);
          window.bench.worker = this;
          this.addEventListener("message", ({ data }) => {
            if (data.progress) window.bench.loaded[data.progress.file] = data.progress.loaded;
            else window.bench.replies.push({ ...data, vectors: data.vectors && Array.from(data.vectors) });
          });
        }
        postMessage(message, ...args) {
          if (message.type === "load") message = { ...message, textDtype: precision, localModelMirror: true };
          window.bench.calls.push({ type: message.type, scope: message.scope });
          return super.postMessage(message, ...args);
        }
      };
    }, dtype);
    await page.goto(origin);
    await page.getByLabel("Inference backend").selectOption(device);
    const adapter = await page.evaluate(async () => {
      const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
      return adapter && { vendor: adapter.info.vendor, shaderF16: adapter.features.has("shader-f16") };
    });
    const cdp = await browser.newBrowserCDPSession();
    const before = await rss(cdp);
    let peak = before;
    sampler = setInterval(() => {
      void rss(cdp).then((value) => { peak = Math.max(value, peak); }).catch(() => {});
    }, 250);
    await page.getByLabel("Describe a scene").fill("A person strumming an acoustic guitar");
    const wall = performance.now();
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('section [role="alert"]') ||
      document.querySelector('[aria-label="Ranked intervals"]'), undefined, { timeout: 120_000 });
    const error = await page.locator('section [role="alert"]').textContent({ timeout: 500 }).catch(() => null);
    if (error) {
      return { requested: device, dtype, adapter, error, peakMiB: peak, observed, errors };
    }
    const ready = performance.now() - wall;
    const first = await page.evaluate(() => ({
      load: window.bench.replies.find((row) => row.loadMs !== undefined),
      reply: window.bench.replies.find((row) => row.vectors),
      metric: JSON.parse(document.querySelector('[data-testid="metrics"]').textContent),
      heartbeats: window.bench.heartbeats,
    }));
    assert.equal(await page.locator('input[type="file"]').count(), 0);
    await page.getByRole("list", { name: "Ranked intervals" }).getByRole("button").first().click();
    await page.waitForFunction(() => document.querySelector("video")?.currentTime > 0);
    const vectors = {};
    const latencies = [];
    for (const [i, query] of [...queries, ...queries].entries()) {
      const result = await page.evaluate(({ id, query }) => new Promise((resolve, reject) => {
        const worker = window.bench.worker;
        const receive = ({ data }) => {
          if (data.id !== id || (!data.vectors && !data.error)) return;
          worker.removeEventListener("message", receive);
          if (data.error) reject(Error(data.error));
          else resolve({ values: Array.from(data.vectors), ms: performance.now() - start });
        };
        const start = performance.now();
        worker.addEventListener("message", receive);
        worker.postMessage({ id, type: "text", query });
      }), { id: -1 - i, query });
      vectors[query] = result.values;
      latencies.push(result.ms);
    }
    const info = await page.evaluate(() => ({ calls: window.bench.calls, loaded: window.bench.loaded, ticks: window.bench.heartbeats }));
    assert(!info.calls.some((call) => call.type === "images" || call.scope === "vision"));
    assert(info.calls.filter((call) => call.type === "load").length === 1);
    assert(!observed.some((request) => request.method !== "GET" || request.pathname.includes("vision_model")));
    assert(info.ticks > 0);
    const result = {
      requested: device, actual: first.reply.device, dtype, browser: browser.version(), adapter,
      loadMs: first.load.loadMs, firstQueryMs: first.metric.latency, firstResultMs: ready,
      baselineMiB: before, peakMiB: Math.max(await rss(cdp), peak), progress: info.loaded,
      latencies, vectors, heartbeats: first.heartbeats, observed, errors,
    };
    await page.getByRole("button", { name: "Local video analysis" }).click();
    await page.getByLabel("Local video").setInputFiles({
      name: "invalid.mp4", mimeType: "video/mp4", buffer: Buffer.from("invalid media"),
    });
    await page.getByRole("button", { name: "Index video" }).click();
    await page.locator('section [role="alert"]').filter({ hasText: "could not decode" }).waitFor();
    assert.equal(await page.getByRole("list", { name: "Ranked intervals" }).count(), 0);
    return { ...result, customInvalidMedia: "passed" };
  } finally {
    clearInterval(sampler);
    await browser.close();
  }
}

try {
  const results = [];
  for (const config of configurations.length ? configurations : ["wasm:int8", "wasm:fp32"]) {
    const [device, dtype] = config.split(":");
    try {
      results.push(await run(device, dtype));
    } catch (error) {
      results.push({ requested: device, dtype, error: error.message });
    }
    const { vectors, observed, latencies, ...summary } = results.at(-1);
    console.log(JSON.stringify(summary));
    await writeFile(output, JSON.stringify(results));
  }
} finally {
  await new Promise((done) => server.close(done));
}
