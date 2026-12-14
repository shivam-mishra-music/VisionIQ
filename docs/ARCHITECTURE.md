# Architecture

## From video to a search result

CLIP learns from paired images and captions. Its training objective rewards matching pairs with higher similarity than mismatched pairs. The image and text encoders therefore produce vectors in a shared space. Index the images once, then each new query needs one text inference and a scan of stored vectors. A sunset query can match lighting and landscape even if the footage has no captions. [OpenAI CLIP model card](https://huggingface.co/openai/clip-vit-base-patch32)

1. **Decode and sample.** The Python engine uses FFmpeg/ffprobe and selects the first available frame in each occupied interval bucket. It pairs the decoded RGB frame with the integer presentation timestamp and filter time base from the same process. Use a local file URL, a video element and canvas for the browser prototype. Start with one sample per second, seek and await a decoded frame, and retain its actual presentation time in seconds relative to playback start. Check variable-frame-rate clips, rotation and seek precision against the reference. A brief appearance between samples can disappear from the index.
2. **Encode and index.** Apply the checkpoint's RGB conversion, resize, crop and pixel normalization. Run the vision encoder and L2-normalize its projected output. Store the timestamp and vector. Process bounded batches and release pixel buffers. The local index caches compact JPEG previews and writes user-facing thumbnails for ranked peaks. A one-hour clip sampled at 1 Hz needs about 7 MiB for 3,600 vectors of 512 float32 values alone. Decoding, weights, activations and UI images require separate memory budgets.
3. **Encode the query.** Use the matching tokenizer and text encoder, project into the same 512-dimensional space and L2-normalize. For unit vectors the dot product equals cosine similarity. A score orders candidate frames for that query. It has no calibrated probability interpretation. Exact linear scanning keeps a single-video index simple and gives a reference against which to measure future search optimizations.
4. **Build intervals.** For the initial baseline, shortlist the ten best samples, break score ties by earlier timestamp and group consecutive shortlisted samples on the sampling grid. Bound each group at the midpoints to neighboring samples in the full timeline, using zero and the clip duration at the ends. The Python engine splits groups across gaps larger than two sampling intervals and bounds the adjacent group edges to half an interval around the observed sample. Rank groups by their highest sample score and use that frame for the thumbnail. Return start, end, best-frame time and cosine. These are approximate intervals. A single red frame can outrank a sustained scene, so evaluate duration and boundary errors as well as rank.
5. **Present and release.** Clicking a result seeks the local player. Keep inference in a worker with a bounded queue and cancellation. Replacing a clip invalidates its index, revokes its object URL and discards pending results from that clip.

## Model and execution choices

| Role | Candidate | Decision and evidence |
| --- | --- | --- |
| Reference visual retrieval | OpenAI CLIP ViT-B/32 in PyTorch, full precision | Two pretrained encoders support open-ended English visual search without task-specific training. Use MPS with batch four on the validated M3 Pro. CPU remains the portable reference and fallback. [Model card](https://huggingface.co/openai/clip-vit-base-patch32) |
| Browser visual retrieval | Xenova ONNX conversion of the same checkpoint, separate projected vision and text encoders via Transformers.js | Reusing the model lets us isolate conversion and precision effects. Custom indexing uses the 88.65 MB INT8 vision graph. Search defaults to the 254.06 MB FP32 text graph after fixed-input comparisons found substantial INT8 text drift. Sessions load independently so instant demo search does not load a vision graph. [ONNX file inventory](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/main/onnx) |
| Later speech retrieval | Whisper tiny.en via Transformers.js | Start with timestamped English transcription, then search normalized transcript spans and seek to the matching phrase. Evaluate recognition errors, repeated phrases and timestamp drift separately. [Model card](https://huggingface.co/Xenova/whisper-tiny.en) |

CLIP scores the visual content of a still image. A person holding a guitar can resemble a person playing it. Color, small objects and action order also merit explicit test cases. Preserve the same preprocessing and projected output in both runtimes. Changing tokenizer, crop or checkpoint can invalidate similarity comparisons. Quantization uses lower precision to reduce weight storage and may change close rankings.

Use ONNX as the serialized inference graph and Transformers.js for preprocessing and execution through ONNX Runtime Web. Start with CPU/WASM as the portable candidate. Probe WebGPU on HTTPS, request an adapter, then load and run the selected graphs before enabling that path. A browser with an adapter can still reject graph operators or precision choices. On failure retry a validated WASM configuration, then show an actionable local error if that fails. MPS is a separate native Python backend. Browser speed, codec coverage and peak memory need device tests. [Transformers.js WebGPU guide](https://huggingface.co/docs/transformers.js/guides/webgpu)

## Browser routes and resource ownership

The Next.js App Router exports four directory indexes. The root layout owns navigation. Each route owns its content, and the route template handles the visual transition. Standard links preserve history and share the layout during navigation. The homepage lazily starts a single Three.js WebGL2 scene with GSAP ScrollTrigger, HTML chapter links and a static reading path for reduced motion or unavailable graphics. Unmounting stops the animation loop, unloads gallery videos, disposes textures and geometry, and releases the WebGL context. The [cinematic storyboard](CINEMATIC_HOME.md) describes its resource boundaries.

Only `/studio/` imports the worker client and local-video workspace. Selecting a clip or opening settings does not initialize a model. Searches and indexes reuse a resident worker within Studio. Leaving Studio aborts active work, terminates its worker and revokes local object URLs. Optional IndexedDB indexes can survive leaving the route. The interactive pipeline at `/technology/` describes the computation without executing it. The static tables at `/benchmarks/` reproduce the documented experiments. Trailing slashes allow a static file server to resolve deep links without a rewrite.

## Instant demo

The original two-clip library ships with a manifest, thumbnails and little-endian float32 reference projections. The browser validates the manifest and ranks the same query against both clips. Original FP32 image vectors and the exported text encoder share the OpenAI CLIP ViT-B/32 projection space. Custom mode keeps independent INT8 visual indexes on device. The workspace presents the same ranked intervals through source-specific timeline markers. A custom sampling interval is part of the index identity and determines the gap rule for interval grouping. See [Phase 4 frontend validation](PHASE_4_UX.md) and [release preparation](RELEASE_PREPARATION.md).

## Local cache and limits

Each index is a private ZIP containing the clip duration, a float64 time array, a float32 vector matrix and JPEG previews. The cache key includes the resolved file path and filesystem identity/metadata, sampling interval, backend, batch size, checkpoint revision and index schema version. A temporary archive is published atomically after encoding and after checking that the video identity stayed stable. Replacing the video or changing these settings creates a new index. Result thumbnails are copied out by rank. Embedding and preview caches can be removed locally when a run is finished.

The CLI handles up to 10,000 samples per run and batches of up to 16 images. Increasing the sampling interval reduces the cache size and model work at the expense of coverage for short events. FFmpeg still decodes through the clip. RGB pixels preserve FFmpeg's decoded orientation and the PIL processor applies CLIP's own resize, crop and normalization. Very large frames, unsupported codecs and media without a usable duration cause the run to fail. Interval ends depend on container duration metadata. For example, an offset Matroska file can advertise an end timestamp from the original time origin, extending the final interval beyond the decoded frames. CLIP uses a 77-token text context, and longer queries are truncated. The deterministic shortlist can return low-similarity candidates for absent concepts and can merge a short clip into one result.

The [Phase 2 validation](PHASE_2_VALIDATION.md) found near-identical CPU and MPS embeddings and matching rankings on the same video. MPS improved the warmed model stage. Full indexing remained close between devices because FFmpeg decoding and RGB frame reads took substantial time. A fresh CLI process loads the model even for an existing index. A resident model can avoid that cost in the interactive application.

## Privacy and delivery

A Next.js static export serves the TypeScript UI, plain CSS, inference worker and locked ONNX Runtime Web files. Browser APIs run after page load. An eligible static host can serve these assets without media processing. For a personal non-commercial demo, evaluate Hobby at release and keep usage within the free plan. The static output can move to another eligible free host. [Next.js static export](https://nextjs.org/docs/app/guides/static-exports) · [Vercel Hobby plan](https://vercel.com/docs/plans/hobby)

Fetch public, revision-pinned model assets directly from the model host after showing the approximate download size. Verify anonymous access, license, cross-origin loading and runtime asset paths on the deployed origin. Asset hosts see ordinary request metadata such as client IP. Source media and queries stay in the tab. Browser Cache Storage holds reusable model assets. IndexedDB can persist private normalized vectors and JPEG previews when the user opts in. Keep analytics out of the prototype. A cold start needs connectivity. Cache eviction, model-host limits and device memory can interrupt loading. Provide progress, cancel and retry. Never route a failed local query to a remote service.

## Proposed repository layout

The Python reference lives under `research/`. The Phase 3 browser application lives under `apps/web/` and has parallel decoding, inference, ranking and cache modules. See the [browser validation report](PHASE_3_VALIDATION.md).

```text
AGENTS.md
README.md
docs/
  ARCHITECTURE.md
  ROADMAP.md
research/
  media/             # FFmpeg sampling, timestamps, optional OpenCV diagnostics
  encoders/          # PyTorch preprocessing and reference image/text inference
  retrieval/         # Local index, scoring and segment grouping
  search.py          # Local CLI
  requirements.txt   # Reference environment versions
evaluation/
  tests/             # Unit tests and opt-in pretrained benchmark
  fixtures/          # Small redistributable examples and provenance
  annotations/       # Query, source ID, relevant intervals, split
  benchmarks/        # Ranking metrics, timing and backend comparisons
apps/web/
  app/               # Next.js routes and client entry
  src/media.ts       # Local decoding and frame lifetime
  src/clip.worker.ts # Model loader and execution backend
  src/retrieval.ts   # Exact scoring and interval grouping
  src/cache.ts       # Opt-in IndexedDB index storage
  tests/             # Ranking tests and real-browser harness
```

Keep the portable contract small. An index records clip duration, sample times, normalized vectors and an encoder configuration identifier. A result references its source clip and peak frame. Evaluation consumes the same interval fields as playback. That boundary lets Python and the browser disagree in a way we can locate and measure.
