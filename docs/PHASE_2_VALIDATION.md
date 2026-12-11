# Phase 2 validation

## Method

The supplied clip was read directly from its local Downloads path. FFprobe reported H.264, 1920×1080, 60 fps, 150.383333 seconds, and 72,194,388 bytes. The engine sampled the first decoded frame of each one-second bucket. Both devices used the same OpenAI CLIP ViT-B/32 checkpoint revision `3d74acf9a28c67741b2f4f2ea7635f0aaf6f0268`, the same RGB preprocessing and text tokenizer, float32 inference and exact cosine ranking.

The host was an M3 Pro with 18 GB of unified memory, macOS 27.2.1, native Python 3.12.5, PyTorch 2.12.1, Transformers 5.12.1 and FFmpeg/ffprobe 8.1.2. The approved checkpoint was provisioned once. Its 605,247,071-byte weight file matched the pinned SHA-256. All later inference loaded local files.

Each of the six backend and batch combinations ran sequentially in a fresh worker process with a new index. The OS file cache may have retained checkpoint or video data across runs. The first-query column measures text encoding and ranking after indexing. The cached repeat calls the CLI search function again in the same worker. It opens the same index and reloads the model, timed separately. Query-stage timing excludes model load, index reads and thumbnail writes. Frame extraction is cumulative FFmpeg read/probe time during indexing and can overlap inference. Total indexing includes frame reads, image preprocessing, model execution, previews and archive publication. Peak RSS is the search process only and excludes FFmpeg and separate GPU allocation accounting.

For the warm image comparison, each worker read the same 16 decoded RGB frames, ran one complete untimed warm-up and then timed three passes at its assigned batch size. The image call includes preprocessing and copies output back to CPU, so timing waits for MPS work to complete. For resident text timing, each worker warmed the seven prompts and then ran all seven three times against the cached vectors. These are local timings for one clip and machine.

## Measured results

All 10 existing tests passed on the host, including pretrained inference on both CPU and MPS. Each sample-video index contained 151 frames at integral playback times from 0 through 150 seconds. The six archives were each 1,104,512 bytes (1.053 MiB), including JPEG previews. Each matrix contained 151 × 512 finite float32 values. The largest L2 norm error was 1.19 × 10⁻⁷.

| Backend | Batch | Load (s) | Frame extraction (s) | Image embedding (s) | Total index build (s) | First query (ms) | Cached repeat query stage (ms) | Resident query median (ms) | Indexing peak RSS (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| CPU | 1 | 2.288 | 3.806 | 7.110 | 11.326 | 21.0 | 20.3 | 14.5 | 1,121 |
| MPS | 1 | 2.557 | 5.498 | 4.923 | 10.837 | 420.5 | 7.7 | 7.2 | 704 |
| CPU | 4 | 2.879 | 5.878 | 4.836 | 11.154 | 22.5 | 21.7 | 16.2 | 1,260 |
| MPS | 4 | 2.492 | 7.225 | 3.582 | 11.249 | 36.4 | 7.9 | 7.4 | 865 |
| CPU | 8 | 2.956 | 6.490 | 4.287 | 11.229 | 28.8 | 26.5 | 20.7 | 1,525 |
| MPS | 8 | 2.485 | 7.354 | 3.375 | 11.180 | 36.6 | 8.3 | 7.2 | 1,012 |

| Backend | Batch | Warm 16-frame pass median (s) | Range across 3 runs (s) | Frames/s from median |
| --- | ---: | ---: | ---: | ---: |
| CPU | 1 | 0.652 | 0.640–0.657 | 24.5 |
| MPS | 1 | 0.365 | 0.363–0.368 | 43.9 |
| CPU | 4 | 0.450 | 0.449–0.457 | 35.6 |
| MPS | 4 | 0.271 | 0.270–0.288 | 59.0 |
| CPU | 8 | 0.441 | 0.438–0.443 | 36.3 |
| MPS | 8 | 0.263 | 0.258–0.268 | 60.7 |

At batch 4, CPU and MPS returned the same ordered raw frame hits and grouped peak timestamps for all 14 prompts. The maximum image-vector component difference was 2.56 × 10⁻⁶ and the maximum paired top-five score difference was 4.92 × 10⁻⁷. Every repeat used the cache and reported zero time in frame extraction and image embedding.

A separate clean-process CPU CLI repeat reused the same index without modifying its size or modification time. It took 3.965 seconds wall clock, including 2.960 seconds to load the model and 21.5 ms for the query stage. Three standalone FFmpeg sampling passes took 10.704, 10.712 and 10.709 seconds. During indexing, this work overlaps inference, which accounts for the shorter cumulative read times in the table.

**Use MPS with batch 4 as the local default.** On repeated identical frame inputs it reached 59.0 frames/s against CPU's 35.6, with lower measured process RSS during full indexing. At batch 4 the whole-video indexing times were close, at about 4.5 seconds per minute of video on either backend. FFmpeg extraction and RGB transfer were substantial. Batch 8 increased MPS image throughput by about 3% over batch 4 while adding 147 MiB of indexing RSS. CPU remains suitable for fallback and showed lower first-query latency in these cold runs. The first MPS query timing varied across fresh workers, and the single cold run per configuration gives limited evidence about tail latency.

After the benchmark removed its temporary frame inputs, the volume reported 9,540,812,800 free bytes, about 8.89 GiB. The model directory occupied about 581 MiB and the ignored validation state occupied about 9 MiB.

## Retrieval and annotation

The private report contains grouped intervals and five raw ranked frame hits for each of the seven prompts. A raw hit's interval spans the midpoints to adjacent samples. Grouped results merge neighboring hits from the ten-frame shortlist and can return fewer than five distinct segments. Cosine similarity orders candidates for a prompt. It did not serve as a confidence probability or a rejection threshold.

A thumbnail spot-check showed plausible hits for the sunflower, guitar and orange leaf. The close-up and collage prompts both ranked an individual eye first. The daisy prompt retrieved the same flower as the sunflower prompt, and the brown-leaf prompt shared its first hit with orange leaf. The broader couple prompt changed the top timestamp, and the ocean result did not clearly show the requested action and setting on inspection. Two unrelated prompts still ranked candidates, including one whose top cosine exceeded the top red-dress score. These examples show why this single clip cannot establish a general score threshold.

No manual ground-truth annotations were available. Retrieval accuracy, Recall@1, Recall@5 and Mean Reciprocal Rank are unverified. Use the [annotation template](../evaluation/annotations/template.json) to label from the original video before reviewing search results. Store completed annotations under the ignored `.visioniq/` directory. Set each case's status to `present`, `absent`, or `ambiguous`. Record each interval as an object with `start_s` and `end_s` in seconds from playback start. Use distractor intervals for near misses, such as a different dress color or holding a guitar without playing it.

For present cases, count a grouped result as a hit at temporal IoU ≥ 0.5 with a labeled interval. Report Recall@1 and Recall@5 as the fraction of present queries with at least one hit by those ranks. For the returned top five, average the reciprocal rank of the first hit, using zero for a miss. Report absent and ambiguous cases separately, including false matches at any threshold chosen on development data.

## Next phase

- Label independent clips and include absent concepts, similar species, crossed attributes, and actions that require motion. Use the existing local output as a reproducible baseline for browser parity.
- Measure decode and RGB transfer early in the browser. Evaluate lower-resolution transfers on the same labeled set before changing preprocessing.
- Keep the model resident across repeated interactive queries and report first-use and steady-state timing separately. Test any decision to suppress weak matches on held-out data.

## Reproduce locally

```sh
VISIONIQ_RUN_PRETRAINED=1 .venv/bin/python -m unittest discover -s evaluation/tests -v
.venv/bin/python -m evaluation.benchmarks.validate /path/to/local/video.mp4
```

Run the benchmark in a host process with MPS available. The harness prints the private output directory and retains raw timing runs, a JSON result for each configuration and both batch-four retrieval result sets. Video, weights, searchable indexes and thumbnails stay outside tracked files.
