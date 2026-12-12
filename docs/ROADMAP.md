# Development roadmap

Phase 1 established the design and environment. Phase 2 implements the local visual engine. The following gates are engineering targets. Labeled retrieval quality and browser measurements are pending.

## 1. Establish feasibility

**Exit criteria.** Record the starting repository, machine, free disk and tool versions. Distinguish Metal capability from observed PyTorch execution. Identify publicly accessible model formats, document data flow and assign a verification step to each runtime. Deliver the README, agent instructions, architecture and this roadmap. The [environment inventory](../README.md) records the host tensor probe. The [architecture](ARCHITECTURE.md) records the model inventory.

## 2. Build the local visual baseline

The local CLI passed its pretrained test on both CPU and MPS and indexed the supplied 150-second sample. Backend agreement, cache reuse and performance were verified. Labeled accuracy remains pending. See the [Phase 2 validation report](PHASE_2_VALIDATION.md).

Start with one short, rights-cleared video containing a guitar scene and a visually similar distractor. Mark both time ranges before running inference. Check disk headroom for the exact files, pin one checkpoint revision, and use native Python 3.12 in an isolated project environment. Decode sample frames with presentation timestamps. Run CLIP on CPU, then repeat on host MPS using identical inputs. Compare preprocessed tensors, vector norms, scores and ranked intervals. Record backend errors or fallbacks explicitly.

**Exit criteria.** Produce at least one reviewable thumbnail, interval and cosine score through real inference. Every result must satisfy `0 ≤ start ≤ peak < end ≤ duration`. Verify finite 512-dimensional outputs and unit norms within 0.001. Record CPU and MPS outcomes, indexing seconds per minute of video and peak process memory. Retain CPU as a usable reference if a model operation fails on MPS.

Build a small labeled corpus before tuning. Use separate source videos for development and held-out evaluation. Include guitar playing versus holding, red versus other cars, sunsets versus indoor warm light, short events and absent concepts. Freeze at least 20 positive query/video cases across at least five held-out videos plus five absent-query cases. Keep near-duplicates within one split.

**Initial quality target.** At least 70% of positive cases should return a correct segment in the top three. A hit requires temporal intersection-over-union of at least 0.5 with any labeled interval, measured as overlap duration divided by union duration. Publish numerator and denominator, top-one hit rate and an example failure from each failing category. For absent queries, report top-score distribution and false matches at any threshold chosen on development data. Ranking alone will always produce a best candidate.

## 3. Validate the browser engine

Chrome validated the static export, WASM and WebGPU execution, index reuse and fallback. Browser ranking diverged from the Python reference, including under matched RGB inputs. Safari and labeled retrieval still need validation. The local instant demo and independently loaded FP32 text encoder are ready for desktop release checks. Mixed precision and the evaluation corpus are documented in [release preparation](RELEASE_PREPARATION.md). See the [browser validation report](PHASE_3_VALIDATION.md).

Start with the same saved RGB fixture and literal query in Python and the worker to isolate model drift. Then test end to end from a video file to include decoder and seeking differences. Verify graph outputs, tokenizer, normalization and timestamp units. Compare WASM int8 and, where available, a supported WebGPU configuration.

**Exit criteria.** Complete local-file indexing and query inference on WASM in both a named Safari version and a named Chromium version. Exercise WebGPU on at least one compatible device before advertising it. With WebGPU disabled, complete the same search on WASM. Target a held-out top-three hit rate within five percentage points of the reference while meeting the Phase 2 quality floor. Report both outcomes on the same split.

Measure three fresh-cache loads and at least 20 warm queries on a fixed clip and device. Report download bytes, model-ready time, indexing throughput, median and p95 warm query latency and available memory observations, naming the measurement method. Count playback time separately. Test cancellation, corrupted or unsupported media, cache eviction/reload and video replacement without stale results. Use the observations to set a supported clip-duration limit and explicit latency budget before release.

## 4. Design the workspace and prepare the public visual-search demo

The Phase 4 interface provides four static routes for the cinematic homepage, AI Studio, interactive architecture and verified benchmarks. Studio owns the playback timeline and advanced indexing controls. See [Phase 4 validation](PHASE_4_UX.md). Public deployment remains a separate step.

Build a static export with file selection, progress, cancel, results and click-to-seek. Offer a small licensed example for first-time visitors. Record model provenance and test free-tier eligibility and quotas at release.

**Exit criteria.** From a signed-out fresh browser, open the public HTTPS URL, index a previously unseen supported clip, run two different visual queries, and seek from a thumbnail into each returned interval. Display the score and timestamp range. Verify successful cold asset loading and a warm-cache repeat. Capture network activity through selection, inference, search and reset, checking URLs, headers and payloads for zero media, filenames, queries or derived content leaving the browser. Confirm zero paid services, public access without credentials, and performance within the Phase 3 budget on the documented device.

## 5. Add speech, then evaluate extra signals

Introduce optional local English ASR and timestamped phrase search. Use transcript spans for spoken words and frame vectors for visual concepts. Evaluate object detection for small-object or localization failures and combine visual and speech rankings only after measuring each independently.

**Exit criteria.** On ten or more labeled spoken-phrase occurrences, target at least eight correct seeks within two seconds of the annotated start. Report word error rate, missed phrases, false matches on absent phrases, and added download and indexing costs. Before enabling detection or combined ranking by default, compare with and without that component on the same held-out cases. Require an improvement on its declared target metric, retention of the visual retrieval floor and continued compliance with the privacy and runtime budgets.
