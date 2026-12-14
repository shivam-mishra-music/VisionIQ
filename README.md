# VisionIQ

VisionIQ is a privacy-first video search engine under development. VisionIQ has a local Python reference and a browser-based prototype. A visitor can search the original demo library or select a local video, type “a person playing guitar”, and get ranked intervals with timestamps, thumbnails and cosine similarity scores. The public site will work without an account. Visual queries come first. Finding an exact spoken sentence requires a later speech index.

**Project status — Phase 4, frontend and workspace.** The local static app runs CLIP ViT-B/32 in a browser worker. Public deployment remains a separate release step.

## Run the browser prototype

Use Node 22.14+ from the 22.x series. From the repository root:

```sh
cd apps/web
npm ci
NEXT_TELEMETRY_DISABLED=1 npm run dev
```

Open `http://localhost:3000/studio/` and search the instant demo with a description such as “a person strumming an acoustic guitar”. The two original clips are pre-indexed. First search loads about 256 MB of FP32 CLIP text assets and the 27 MB runtime. Use **Local video analysis** to choose and index a video with the separate INT8 vision encoder. Thumbnail results and timeline markers jump to the best sampled frame and play through the interval end. Advanced settings include sampling frequency, backend selection, and opt-in IndexedDB. See the [Phase 4 workspace guide](docs/PHASE_4_UX.md).

```sh
npm test
npm run check
NEXT_TELEMETRY_DISABLED=1 npm run build
python3 -m http.server 8000 --directory out
```

The homepage at `/` introduces Studio through five scroll-driven chapters in a [Three.js gallery](docs/CINEMATIC_HOME.md). Use the chapter links to jump or the pause button to stop ambient motion. Open `/technology/` to trace the retrieval pipeline and `/benchmarks/` for the measured comparisons. Reduced-motion preferences disable entrances, floating, pointer depth, and smooth scrolling. The last command serves the static export for local verification. Chrome validated both WASM and WebGPU on the sample. WASM is the current default. Safari coverage and labeled retrieval accuracy remain open. See [release preparation](docs/RELEASE_PREPARATION.md) for the precision decision, original demo corpus and open release checks.

## Run the Python reference locally

From the repository root, create a virtual environment that can reuse compatible packages from the existing native Python interpreter.

```sh
/Library/Frameworks/Python.framework/Versions/3.12/bin/python3 -m venv --system-site-packages .venv
.venv/bin/python -c 'import torch, transformers, numpy, PIL; print(torch.__version__, transformers.__version__, numpy.__version__, PIL.__version__)'
```

See [the tested package versions](research/requirements.txt). The development machine already has those packages, including PyTorch. If a required version is missing on another machine, install it into the venv after checking disk space. FFmpeg and ffprobe must be on PATH.

The opt-in provisioning command fetches the pinned `openai/clip-vit-base-patch32` asset set into `.models/`. Allow at least 1 GiB free on that volume. The checkpoint listing reports about 605 MB for the weights, with roughly 2 MB more for tokenizer and config files. The command verifies the published weight SHA-256. Normal search loads local assets and never downloads weights. OpenAI publishes the original CLIP implementation under MIT. The Hugging Face checkpoint is an OpenAI-authored conversion of that model and the model card has no independent license field. Preserve provenance and review redistribution terms before mirroring model files. [Pinned checkpoint file list](https://huggingface.co/openai/clip-vit-base-patch32/tree/3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268) · [OpenAI CLIP license](https://github.com/openai/CLIP/blob/main/LICENSE)

With approval to download the checkpoint, run:

```sh
.venv/bin/python -m research.encoders.assets
```

Place a video you can use at `samples/sample.mp4`, or pass its existing local path. Start with a short clip containing a labeled target scene and a visually similar distractor.

```sh
.venv/bin/python -m research.search samples/sample.mp4 "a person playing guitar" \
  --interval 1 --device auto --results 5 --batch-size 4
```

The CLI prints JSON with the actual backend, cache status, timings and ranked intervals in seconds. Each result includes the best sampled timestamp, raw cosine score and a local JPEG path. The result limit is an upper bound because adjacent hits merge. Repeat with a different query and the same video, interval, backend and batch size to reuse the index. `auto` tries MPS when available and retries on CPU after a backend failure. Use explicit `cpu` and `mps` for reproducible comparisons. Results and indexes stay in the ignored `.visioniq/` directory and contain material derived from your video.

## Verify and benchmark

```sh
.venv/bin/python -m unittest discover -s evaluation/tests -p test_unit.py -v
VISIONIQ_RUN_PRETRAINED=1 .venv/bin/python -m unittest discover -s evaluation/tests -p test_pretrained.py -v
```

Unit tests include genuine FFmpeg decoding of generated variable-frame-rate media, deterministic ranking checks and a mocked encoder for cache behavior. The opt-in test uses the pinned pretrained weights with generated footage and runs CPU and MPS in separate processes when MPS is available. It measures model initialization, cumulative frame reads, image preprocessing and inference, query encoding and ranking, and peak process RSS. Frame reads can overlap with FFmpeg work between batches. Query latency excludes model loading, index reads and thumbnail writes. CPU/MPS comparison on generated footage is a functional check. Retrieval quality requires labeled real videos.

### Phase 2 validation

All 10 tests passed with the pinned pretrained checkpoint, including CPU and host MPS inference. The 150.383-second local sample produced 151 normalized visual embeddings and a 1.053 MiB index. Batch-4 CPU and MPS returned the same ranked timestamps for seven requested prompts and seven additional probes. Repeat searches used the cached index with zero frame extraction or image embedding.

MPS with batch four is the recommended local default. With identical predecoded inputs, warm MPS reached 59.0 frames/s and CPU reached 35.6 frames/s. Full indexing took 11.249 seconds on MPS and 11.154 seconds on CPU, reflecting substantial frame extraction and transfer time. No manual labels were available. See the [validation report](docs/PHASE_2_VALIDATION.md) for the full measurements, limitations, annotation method and benchmark commands.

## Development machine

Inspected 11 December 2026 using `system_profiler`, `sw_vers`, `uname -m`, `df -h .`, executable version checks and Python imports.

| Component | Observed locally |
| --- | --- |
| Mac | MacBook Pro (Mac15,6), Apple M3 Pro, arm64 |
| CPU and GPU | 11 CPU cores (5 performance, 6 efficiency), 14 GPU cores, Metal supported |
| Unified memory | 18 GB shared by CPU and GPU |
| OS | macOS 27.2.1, build 26B131 |
| Project volume | 460 GiB total, 9.7 GiB available at inspection |
| Default Python | Homebrew Python 3.14.7, no discoverable torch module |
| Alternate Python | Native arm64 Python 3.12.5 at `/Library/Frameworks/Python.framework/Versions/3.12/bin/python3`, PyTorch 2.12.1 imports |
| Node.js and npm | Default v26.10.0 and 11.19.1. An alternate Node v22.14.0 is at `/usr/local/bin/node` |
| Git | 2.54.0 (Apple Git-157) |
| FFmpeg and ffprobe | Both 8.1.2, Homebrew FFmpeg built with VideoToolbox |
| Developer tools | Active path `/Library/Developer/CommandLineTools` |

The 3.12 interpreter is the first choice for the reference experiment because it already loads a native PyTorch build. The sandbox probe returned `is_built() == True` and `is_available() == False` for MPS. Outside the sandbox the same interpreter returned True for both probes. A two-element tensor of ones plus one on the MPS device copied back to CPU as [2.0, 2.0], confirming native GPU execution. A complete CLIP forward pass still needs validation on the chosen device. FFmpeg's VideoToolbox support concerns media codecs. PyTorch uses MPS for tensor operations. [Apple’s PyTorch on Metal guide](https://developer.apple.com/metal/pytorch/)

Both observed Node versions exceed the documented Next.js minimum of 20.9. At web setup, choose a version supported by the selected Next.js release and deployment builder, then pin it and verify a clean static build. With 9.7 GiB free, inventory package caches and the sizes of the selected weights and fixtures before provisioning. Use short clips and fetch only the required model files. [Next.js installation requirements](https://nextjs.org/docs/app/getting-started/installation)

## Where to start

1. Read the [architecture](docs/ARCHITECTURE.md) for the model choice, proposed directory tree and the path from pixels to a ranked interval.
2. Use the [roadmap](docs/ROADMAP.md) to design the first Python retrieval experiment and judge whether a browser version preserves its results.
3. Follow the [engineering instructions](AGENTS.md) when making changes.
