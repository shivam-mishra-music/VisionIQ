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
  ".txt": "text/plain", ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".webp": "image/webp", ".woff2": "font/woff2", ".wasm": "application/wasm", ".mp4": "video/mp4", ".jpg": "image/jpeg",
};
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const base = url.pathname.startsWith(modelPrefix) ? models : root;
    const relative = base === models ? url.pathname.slice(modelPrefix.length) : `.${url.pathname}`;
    const path = resolve(base, relative.endsWith("/") ? relative + "index.html" : relative);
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
      window.bench = { replies: [], calls: [], terminations: 0, loaded: {}, worker: null, heartbeats: 0 };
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
        terminate() { window.bench.terminations++; return super.terminate(); }
        postMessage(message, ...args) {
          if (message.type === "load") message = { ...message, textDtype: precision, localModelMirror: true };
          window.bench.calls.push({ type: message.type, scope: message.scope });
          return super.postMessage(message, ...args);
        }
      };
    }, dtype);
    const layoutSizes = [[1440, 950], [768, 1024], [390, 844], [320, 740]];
    const destinations = [["/", "Search beyond the frame."], ["/technology/", "Inside the engine."], ["/benchmarks/", "Benchmarks."], ["/studio/", "AI Studio."]];
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [path, heading] of destinations) {
      const direct = await page.goto(origin + path);
      assert.equal(direct.status(), 200);
      await page.getByRole("heading", { level: 1, name: heading }).waitFor();
      await page.reload();
      await page.getByRole("heading", { level: 1, name: heading }).waitFor();
      if (path !== "/studio/") assert.equal(await page.locator("#workspace").count(), 0);
      for (const [width, height] of layoutSizes) {
        await page.setViewportSize({ width, height });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + " overflows at " + width);
        if (process.env.VISIONIQ_SCREENSHOTS && (width === 1440 || width === 390)) {
          const preview = await context.newPage();
          try {
            await preview.emulateMedia({reducedMotion:"reduce"});
            await preview.setViewportSize({width, height});
            await preview.goto(origin + path);
            await preview.evaluate(async () => {
              await document.fonts.ready;
              await Promise.all([...document.images].filter(img => img.loading !== "lazy").map(img => img.decode()));
            });
            await preview.screenshot({ path: resolve(process.env.VISIONIQ_SCREENSHOTS, (path.split("/")[1] || "home") + "-" + width + ".png") });
          } finally {
            await preview.close();
          }
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.getByRole("link", { name: "VisionIQ home" }).click();
    await page.locator(".camera-rig").waitFor();
    assert.equal(await page.locator(".camera-rig").evaluate(el => getComputedStyle(el).transform), "none");
    await page.getByRole("button", { name: "Next still" }).click();
    assert.equal(await page.locator('.film-plane[data-layer="0"] .film-title').innerText(), "Tideline");
    assert.match(await page.locator('.stage-atmosphere [data-lit="true"]').evaluate(el => getComputedStyle(el).backgroundImage), /tideline/);
    assert.equal(await page.locator('.stage-atmosphere [data-lit="true"]').evaluate(el => getComputedStyle(el).transitionDuration), "0s");
    await page.getByRole("button", { name: "Previous still" }).click();
    await page.getByRole("button", { name: "Previous still" }).click();
    await page.getByRole("button", { name: "Play clip" }).click();
    await page.waitForFunction(() => document.querySelector(".film-plane video")?.currentTime > 0);
    await page.getByRole("button", { name: "Pause clip" }).click();
    await page.evaluate(() => { window.navigationSentinel = true; });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator("[data-depth-stage]").hover({ position: { x: 64, y: 78 } });
    await page.waitForFunction(() => Math.abs(parseFloat(document.querySelector("[data-depth-stage]").style.getPropertyValue("--yaw"))) > 1);
    // Exercise a full selection transition and camera recenter. Frame intervals measure
    // main-thread scheduling in this browser, not GPU render time.
    const frameWindow = page.evaluate(() => new Promise(resolve => {
      const gaps = [];
      let first, previous;
      const sample = time => {
        first ??= time;
        if (previous !== undefined) gaps.push(time - previous);
        previous = time;
        if (time - first < 1200) requestAnimationFrame(sample);
        else {
          gaps.sort((a,b) => a-b);
          resolve({ frames: gaps.length, medianMs: gaps[Math.floor(gaps.length * .5)], p95Ms: gaps[Math.floor(gaps.length * .95)] });
        }
      };
      requestAnimationFrame(sample);
    }));
    const nextFrame = page.getByRole("button", {name: "Next still"});
    await nextFrame.click();
    await nextFrame.click();
    const timing = await frameWindow;
    await page.waitForFunction(() => document.querySelector("[data-depth-stage]").style.getPropertyValue("--yaw") === "0.000deg");
    assert.equal(await page.locator('.film-plane[data-layer="0"] .film-title').innerText(), "Tideline");
    assert.match(await page.locator('.stage-atmosphere [data-lit="true"]').evaluate(el => getComputedStyle(el).backgroundImage), /tideline/);
    if (process.env.VISIONIQ_SCREENSHOTS) {
      await page.screenshot({path:resolve(process.env.VISIONIQ_SCREENSHOTS, "home-tideline-1440.png")});
    }
    await page.evaluate(() => scrollTo({ top: 300, behavior: "instant" }));
    await page.waitForFunction(() => parseFloat(document.querySelector("[data-camera]").style.getPropertyValue("--travel")) > 0.1);
    await page.getByRole("link", { name: "Technology", exact:true }).click();
    await page.getByRole("button", { name: /Text encoder/ }).click();
    await page.locator("#node-detail h2").filter({hasText:"Text encoder"}).waitFor();
    await page.getByRole("link", { name: "Benchmarks", exact:true }).click();
    await page.getByRole("heading", { name:"Benchmarks." }).waitFor();
    await page.goBack();
    await page.getByRole("heading", { name:"Inside the engine." }).waitFor();
    await page.goForward();
    await page.getByRole("heading", { name:"Benchmarks." }).waitFor();
    await page.getByRole("link", { name:"Launch Studio" }).click();
    await page.locator("#workspace").waitFor();
    assert.equal(await page.locator("[data-camera]").count(), 0);
    assert.equal(await page.evaluate(() => window.navigationSentinel), true, "Links and history should navigate without a document reload");
    assert(!observed.some(request => request.pathname.includes("/onnx/") || request.pathname.includes("/runtime/")));
    assert.equal(await page.evaluate(() => window.bench.calls.length), 0);
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByLabel("Inference backend").selectOption(device);
    await page.getByText("Advanced settings", { exact: true }).click();
    await page.getByRole("button", { name: "Yellow sunflower", exact: true }).click();
    assert.equal(await page.getByLabel("Describe a scene").inputValue(), "A yellow sunflower with a dark center");
    assert.equal(await page.evaluate(() => window.bench.calls.length), 0);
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
    assert(await page.getByRole("button", { name: /^Play match/ }).count() > 0);
    if (process.env.VISIONIQ_SCREENSHOTS) {
      await page.locator("#workspace").screenshot({ path: resolve(process.env.VISIONIQ_SCREENSHOTS, "workspace.png") });
    }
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
    assert.deepEqual(observed.filter(request => !["GET","HEAD"].includes(request.method) || request.pathname.includes("vision_model")), []);
    assert(info.ticks > 0);
    const result = {
      requested: device, actual: first.reply.device, dtype, browser: browser.version(), adapter,
      loadMs: first.load.loadMs, firstQueryMs: first.metric.latency, firstResultMs: ready,
      baselineMiB: before, peakMiB: Math.max(await rss(cdp), peak), progress: info.loaded,
      latencies, vectors, heartbeats: first.heartbeats, observed, errors, layoutWidths: layoutSizes.map(([width]) => width),
      reducedMotion: "passed", scrollCamera: "passed", routes: destinations.map(([path]) => path), history: "passed", pointerDepth: "passed", heroFrameWindow: timing,
    };
    await page.getByRole("button", { name: "Local video analysis" }).click();
    await page.getByLabel("Local video").setInputFiles({
      name: "invalid.mp4", mimeType: "video/mp4", buffer: Buffer.from("invalid media"),
    });
    await page.getByRole("button", { name: "Index video" }).click();
    await page.locator('section [role="alert"]').filter({ hasText: "could not decode" }).waitFor();
    assert.equal(await page.getByRole("list", { name: "Ranked intervals" }).count(), 0);
    await page.getByRole("button", {name: "Instant demo", exact: true}).click();
    await page.getByRole("button", {name: "Playing guitar", exact: true}).click();
    await page.getByRole("button", {name: "Search", exact: true}).click();
    await page.getByRole("list", {name: "Ranked intervals"}).waitFor();
    const previousStops = await page.evaluate(() => window.bench.terminations);
    await page.getByRole("link", { name:"Technology", exact: true }).click();
    await page.getByRole("heading", {name: "Inside the engine."}).waitFor();
    await page.waitForFunction(stops => window.bench.terminations > stops, previousStops);
    return { ...result, customInvalidMedia: "passed", workerDisposal: "passed" };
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
  if (results.some(result => result.error)) process.exitCode = 1;
} finally {
  await new Promise((done) => server.close(done));
}
