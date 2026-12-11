# Phase 3 browser validation

## Runtime and static hosting

The browser project pins Next.js 16.5.1, React 19.3.1, Transformers.js 4.3.2 and the ONNX Runtime Web version resolved by the lockfile, `1.31.0-dev.20260914-8d85527a0`. Use the repository's Node 22.14+ setup. The initial Transformers.js 3.8.1 candidate was replaced after npm reported vulnerable dependencies. The install audit for the replacement reported zero findings.

Both encoders come from `Xenova/clip-vit-base-patch32` revision `6b7c523703ae26e39be4b03774966f8571c7f523`. The repository identifies this conversion as MIT. Its int8 graphs have SHA-256 digests `0ab0c1b3ace708e539633af1744d5a95247fe4e14d3e08ff197ef82a6cb9bd93` (vision) and `18845f2ccc35223bb7fec403383a131154b11ac0918df25cf51986df5efd3a21` (text). The two graphs total 152,719,668 bytes. Including configuration and tokenizer data gives about 155 MB. The ONNX runtime is copied from the locked package into the static export and served from the application origin. [Pinned ONNX model inventory](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/6b7c523703ae26e39be4b03774966f8571c7f523/onnx)

Next.js exports `apps/web/out/`. An origin serving that directory at its root needs no Python service, model API, cookies or login. Use HTTPS on a public static host for WebGPU, local browser hashing and storage APIs. The weights are fetched from the revision-pinned public model repository. Private sources and outputs live outside the static export.

The app samples a decoded frame at each one-second seek and records `requestVideoFrameCallback`'s `mediaTime`. The native browser decoder may choose the frame active at the seek time for a variable-frame-rate source. The Python reference selects the first available frame in each occupied bucket. Four RGB frames at a time are transferred to the worker. It retains the vision and text sessions, projects to 512 dimensions and normalizes the vectors. The main thread ranks exact cosine values and applies the Python interval grouping rules. Cancellation aborts a pending seek or cache write and terminates active inference. Standard operation is session-only. The opt-in IndexedDB cache keys by a full-file chunk digest, sampling method, pinned model revision and precision.

## Benchmark and parity design

The Chrome suite serves only the static export on loopback and supplies the private video through a browser file picker. The run records cold page-to-model readiness after the indexing request, frame seek and pixel/thumbnail capture time, worker image time and summed wall-clock indexing. For the warm model load, it opens a new page on the same origin with the model browser cache intact and checks an IndexedDB index hit. Query times include worker text embedding and local ranking for a resident model. The first query includes first-use text execution. HTTP trace checks allow GET/HEAD for application and model assets. Blob URLs are local to the browser.

The full-clip parity pass uses all 14 Phase 2 prompts. It compares the top frame, exact ordered top five, top-five overlap and grouped intervals against the Python reference. A second pass gives the browser worker lossless PNGs from the same FFmpeg-sampled reference frames. Computing rankings over that subset isolates source video decoding and seek behavior. Any same-RGB drift still combines the quantized ONNX graph, browser runtime and image preprocessing. These comparisons use an unlabeled clip and measure implementation agreement.

## Actual browser results

The static export ran in installed Chrome 158.0.8127.108 on the M3 Pro. The benchmark used headless Chrome with WebGPU enabled. An adapter probe under the same flags reported Apple Metal 3 with `isFallbackAdapter: false`. Both modes decoded the full private 1080p clip and produced 151 normalized 512-dimensional embeddings. Every sampled timestamp from 0 through 150 seconds matched the Python reference. The maximum unit-norm error was 5.96 × 10⁻⁸ for each backend.

| Measurement | WASM | WebGPU |
| --- | ---: | ---: |
| CLIP payload | 154,949,606 bytes | 154,949,606 bytes |
| Cached runtime payload from the static origin | 26,914,834 bytes | 26,914,834 bytes |
| Cold model load | 14.598 s | 15.563 s |
| Warm model load after reload | 0.880 s | 0.989 s |
| Frame seeks, pixel capture and previews | 15.069 s | 15.105 s |
| Image inference batches including preprocessing and worker transfer | 31.751 s | 32.588 s |
| Image throughput | 4.76 frames/s | 4.63 frames/s |
| Total indexing | 46.823 s | 47.695 s |
| First query with resident model | 18.1 ms | 238.8 ms |
| 20 subsequent resident queries, median / p95 | 20.2 / 24.9 ms | 40.0 / 49.4 ms |
| First query after cached-index reload | 36.6 ms | 93.6 ms |

Three fresh browser contexts measured WASM model load at 15.545, 18.154 and 14.598 seconds. The table uses the complete audited run. Logical payload sizes come from model progress and local runtime files. Model fetch times include network variability. The full indexing results use one completed run per backend. A warmed load reinitialized the worker from cached model assets. A resident query kept the worker's sessions alive. These conditions have different costs.

Both full runs verified local indexing and query inference, playable results, IndexedDB reuse with zero frame reads or image inference, cache clearing, cancellation, invalid-media handling and replacement without stale results. The HTTP trace showed only GET/HEAD traffic to the static origin and the pinned model host or its asset CDN. A separate three-second generated clip indexed and searched on WASM when Chrome had GPU disabled and WebGPU was requested.

WASM is the default for this prototype because it was faster on this Mac and graph pair. Automatic and explicit WebGPU remain selectable. Safari 27.2 is installed. Its WebDriver refused a session because Safari's Allow Remote Automation setting was off, so Safari inference remains unverified. The 180-second and 256 MiB limits bound prototype resource use. They are implementation limits, not cross-device performance guarantees.

## Python-to-browser ranking agreement

| Metric | WASM | WebGPU |
| --- | ---: | ---: |
| Full-video top-1 timestamp | 6 / 14 | 7 / 14 |
| Full-video exact ordered top five | 0 / 14 | 0 / 14 |
| Full-video top-five overlap across prompts | 38 / 70 | 41 / 70 |
| Full-video top grouped interval within 20 ms | 5 / 14 | 6 / 14 |
| Full-video complete grouped list within 20 ms | 0 / 14 | 0 / 14 |
| Full-video score mean absolute error / maximum | 0.0351 / 0.1148 | 0.0346 / 0.1188 |
| Same-RGB subset top-1 | 11 / 14 | 13 / 14 |
| Same-RGB subset exact ordered top five | 0 / 14 | 0 / 14 |
| Same-RGB subset top-five overlap | 54 / 70 | 56 / 70 |
| Same-RGB image cosine, median / minimum | 0.942 / 0.885 | 0.937 / 0.864 |
| Browser-decoded versus same-RGB image cosine, median / minimum | 0.982 / 0.966 | 0.983 / 0.962 |

Both browser backends used 17 identical lossless RGB fixture frames in the subset experiment. Candidate set size and content differ between the full clip and subset. Consequently, the top-rank percentage difference between those rows cannot be attributed solely to decoding. The pointwise comparison isolates the browser decoder's contribution on those 17 matched times. The other differences include image preprocessing and the ONNX vision graph.

A separate **Node.js CPU diagnostic** held the text tokenizer and inputs fixed. All 14 token sequences matched Python. FP32 ONNX text vectors matched PyTorch with median cosine effectively 1.0000. The int8 text graph had median cosine 0.8852 against FP32, ranging from 0.7828 to 0.9648. WASM browser text vectors agreed with the Node int8 result to effectively 1.0000 median cosine. This isolates substantial text drift to the int8 artifact. In an offline substitution using the same WASM image index, Node int8 text reproduced 39 of 70 reference top-five entries and Node FP32 text reproduced 47. Text precision alone left the exact ordered top-five count at zero. The deployed graph choice would need evaluation on labeled clips.

No manual labels were available. These figures establish implementation agreement and identify quantization sensitivity. They do not validate retrieval accuracy. Prioritize testing a higher-precision or differently quantized text graph and a labeled holdout before release. Profile browser frame extraction and resize alongside inference. Verify Safari with the same fixture design.

## Reproduce

Run these from the repository root, replacing the example paths with the private source and existing Phase 2 JSON:

```sh
.venv/bin/python -m evaluation.benchmarks.browser_reference "$VIDEO" "$PHASE2_JSON"
ROOT="$PWD"
cd apps/web
NEXT_TELEMETRY_DISABLED=1 npm run build
node --experimental-strip-types tests/browser.mjs "$VIDEO" "$PHASE2_JSON" \
  "$ROOT/.visioniq/browser-validation" wasm "$ROOT/.visioniq/browser-fixtures"
node --experimental-strip-types tests/browser.mjs "$VIDEO" "$PHASE2_JSON" \
  "$ROOT/.visioniq/browser-validation" webgpu "$ROOT/.visioniq/browser-fixtures"
cd "$ROOT"
.venv/bin/python -m evaluation.benchmarks.browser_parity "$PHASE2_JSON" \
  .visioniq/browser-fixtures/text.json .visioniq/browser-validation/wasm.json
```

The Chrome harness also supports a Chrome executable override through `VISIONIQ_CHROME` and a GPU-disabled fallback run through `VISIONIQ_DISABLE_GPU=1`. The text diagnostic uses `tests/text-precision.mjs` from the web project. Give it a local model directory with the pinned tokenizer/config files and `onnx/text_model_int8.onnx` plus `onnx/text_model.onnx`, the generated `text.json` and a private output path. The diagnostic graphs are local evaluation assets. The app uses the int8 graphs listed above.

## Instant-demo preparation

A future static demo can use a separate manifest with a licensed video URL, license and attribution, duration, sample times, preview URLs and a little-endian float32 matrix with 512 columns. Validate dimensions and unit norms at load and bind the manifest to the model revision, graph precision and preprocessing version. Populate the existing index shape from that manifest, load the matching local text encoder and use the same ranking pipeline. No user video or private derived data is needed for that feature.
