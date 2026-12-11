# Phase 3 optimisation and release preparation

## Precision decision

Use FP32 text on WASM as the current desktop default. Keep the INT8 vision graph for custom-video indexing. The demo uses visual vectors computed in advance from the original FP32 PyTorch CLIP checkpoint. Both the original checkpoint and the pinned Xenova conversion descend from OpenAI CLIP ViT-B/32. They produce vectors in the same 512-dimensional projection space. The browser validates the exact demo checkpoint revision, precision, structure and norms. No video inference is needed to query the demo.

The FP32 ONNX text graph reproduced all 14 top-ranked frames and all 70 top-five entries when only the text vector changed on a fixed image matrix. The INT8 text graph did not. FP32 adds 189,987,762 bytes over INT8. The app loads the encoders separately so the public demo downloads only text assets and runtime. The FP16 graph was not present at inspection. The Apple browser adapter reported `shader-f16`. Runtime support requires actually loading and executing that graph. Its approximately 127 MB download is pending approval.

## Local Chrome benchmark

Chrome 158.0.8127.108 ran the same exported application and worker with matching locally cached model files served over loopback. One fresh browser process per configuration ran a natural-language demo query, then ran the same 14 Phase 2 prompts twice. Resident query timing is worker round-trip for text inference, excluding UI and ranking. The cold load times measure local asset reads and session creation. They do not estimate public internet download time. Peak memory is sampled aggregate browser-process RSS at 250 ms, including renderer and GPU processes, with possible double-counted shared pages. It is an upper-level process measurement rather than isolated WASM or GPU allocation.

| Backend | Text | Text payload (MB) | Load (s) | First result (s) | Resident median / p95 (ms) | Baseline / peak RSS (MiB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| WASM | INT8 | 66.30 | 0.706 | 1.346 | 15.40 / 19.33 | 667 / 1,666 |
| WASM | FP32 | 256.29 | 1.289 | 1.920 | 12.25 / 18.72 | 667 / 2,534 |
| WebGPU | INT8 | 66.30 | 0.676 | 1.418 | 39.85 / 48.97 | 666 / 1,832 |
| WebGPU | FP32 | 256.29 | 1.208 | 2.235 | 9.40 / 14.65 | 667 / 3,066 |

End-to-end first result includes the demo manifest and vectors, text setup, inference and rendering. The additional cached runtime payload is 26.91 MB. Loading both encoders for custom video requires approximately 154.95 MB of INT8/INT8 model assets or 344.94 MB for INT8/FP32, before the runtime. The demo assets total less than 0.5 MiB. Query processing ran in a worker while the page timer continued to fire. The RSS and timing measurements are for a single desktop setup and one run per cell. WebGPU FP32 was faster for resident text. WASM FP32 had a faster first result and lower peak process RSS in this run.

## Fixed-input ranking comparison

For each measured browser text configuration, take the existing 151 INT8 visual vectors for that browser backend from Phase 3. Keep that matrix, sample times, queries and score calculation fixed. The first comparison substitutes native PyTorch FP32 text vectors into the same matrix. The second compares against the full Python FP32 image and text reference on the same timestamps. This separates changes caused by text precision from the remaining visual encoding and decoder differences. Top-five overlap counts shared frame identities across 14 queries, out of 70.

| Backend and text | Median cosine to Python text | Fixed image top-1 / top-five overlap | Full Python top-1 / top-five overlap |
| --- | ---: | ---: | ---: |
| WASM INT8 | 0.8847 | 7/14 · 51/70 | 6/14 · 38/70 |
| WASM FP32 | 1.0000 | 14/14 · 70/70 | 7/14 · 47/70 |
| WebGPU INT8 | 0.8850 | 10/14 · 45/70 | 7/14 · 41/70 |
| WebGPU FP32 | 1.0000 | 14/14 · 70/70 | 7/14 · 44/70 |

None of the four configurations reproduced an entire ordered Python top-five list on the full reference. With fixed images, mean absolute score error fell from about 0.0276 with INT8 text to below 0.000001 with FP32 text. Improvement in the text encoder does not establish full-pipeline parity or retrieval accuracy.

A new native PyTorch CPU reference loaded the existing FP32 checkpoint in 2.539 s. After one warm-up pass it encoded the same 14 prompts twice, at 15.37 ms median and 16.87 ms p95, with 634 MiB peak process RSS. This timing excludes browser startup, network and ranking. The [Phase 2 report](PHASE_2_VALIDATION.md) contains measured MPS and CPU full-FP32 indexing on the same clip. The [Phase 3 report](PHASE_3_VALIDATION.md) records the prior 151-frame browser vision runs subsequently reused here.

## Original corpus and rejection experiment

The generator creates four 18-second, 640×360 animated clips with 12 storyboard scenes in total. Development uses a workbench and a park. Holdout uses a separate courtyard and terrace with different assets and no reused shots. The scenes cover motion, foreground objects and close distractors, including strumming versus holding a guitar, a sunflower versus a daisy, and a basketball versus an orange fruit. The original artwork and video are made available under CC0 1.0. Artwork, previews and generated features are sourced only from this original corpus. [CC0 dedication](https://creativecommons.org/publicdomain/zero/1.0/) · [OpenAI CLIP](https://github.com/openai/CLIP) · [Pinned Xenova browser conversion](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/6b7c523703ae26e39be4b03774966f8571c7f523)

The development videos and their precomputed indexes are in the static demo. The generator writes holdout videos, previews and vectors to ignored local storage. The [query cases](../evaluation/demo/cases.json) list design intents. They are not independently reviewed labels. The [annotation template](../evaluation/demo/annotation-template.json) instructs a reviewer to watch each split without access to model results and record intervals, distractors and ambiguous or absent concepts. Recall@1, Recall@5 and MRR remain unreported.

The exploratory rejection experiment set the cutoff to the highest development absence score, 0.2591, and accepted only higher values. It uses original FP32 PyTorch image and text vectors, the same reference space used by the demo. Development target prompts scored 0.2624–0.2946 and deliberate absences scored 0.2056–0.2591. With that cutoff frozen, holdout target prompts scored 0.2792–0.2928 and deliberate absences scored 0.2029–0.2628. All four intended positives and one of four intended absences cleared the cutoff. The absent red-mug prompt retrieved the blue mug and cleared the cutoff. The design intents support this diagnostic only. The experiment leaves rejection disabled.

## Release checks and remaining gates

- Five TypeScript tests, all ten Python tests with genuine CPU inference enabled, type-checking and the local production export passed. Installed Chrome demonstrated genuine arbitrary-text retrieval, playable intervals and activity during worker inference. A separate FP32 WASM smoke run completed the first result in 1.832 s over loopback, then verified that a malformed local video produced a clear error and left no stale demo results. The desktop prototype retains the prior custom-video vision graph and ranking pipeline. Re-running real custom indexing with the new lazy-loading split awaits the INT8 vision asset download approval. The previous full custom-video run is recorded in the Phase 3 report.

- Static export works without authentication, server inference, a paid API or external video uploads. Only the two original demo clips and their public indexes are present in the export. User video files and embeddings stay in the browser. Browser model fetches are pinned public GETs, and the demo loads no vision graph.
- Backend switching preserves the precomputed demo vectors. Local custom analysis remains a separate mode with opt-in IndexedDB and versioned cache keys.
- Safari's registered validation blocker remains its disabled WebDriver automation setting. No new Safari execution measurements are available.
- Public release remains pending independent retrieval labels, cold real-network measurements for the larger FP32 graph, and a review of device memory and download tradeoffs. No public deployment occurred.

## Reproduce

From the repository root, generate the original assets and score the frozen development and holdout design queries:

```sh
.venv/bin/python -m evaluation.demo.generate
.venv/bin/python -m evaluation.demo.evaluate
```

For normal use:

```sh
cd apps/web
npm ci
NEXT_TELEMETRY_DISABLED=1 npm run dev
```

For production verification:

```sh
npm test
npm run check
NEXT_TELEMETRY_DISABLED=1 npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory out
```

With existing cached graphs and Phase 3 fixture data in the ignored workspace paths:

```sh
# From apps/web with Node 22.x
node --experimental-strip-types tests/release.mjs \\
  ../../.visioniq/browser-diagnostic ../../.visioniq/browser-fixtures/text.json \\
  ../../.visioniq/browser-validation/release.json wasm:int8 wasm:fp32 webgpu:int8 webgpu:fp32

# From the repository root
.venv/bin/python -m evaluation.benchmarks.mixed_precision .visioniq/browser-validation \\
  .visioniq/validation/phase-2-gu2ig35n/mps-4.json .visioniq/browser-fixtures/text.json
```
