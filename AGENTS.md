# Working on VisionIQ

Build a public, login-free application for natural-language search over a user's own video. Every result must come from real local inference and include a playable time range, a representative thumbnail and a clearly identified similarity score.

- Keep development and hosting at zero additional cost. Use freely accessible weights, local compute and a free static deployment within its terms and quotas. Exclude paid APIs, remote inference, hosted GPU jobs and billing-dependent fallbacks.
- Keep video, audio, queries, filenames, thumbnails, embeddings and transcripts on the device. Treat derived data as private. Keep clip-specific state in memory by default. Permit network fetches for documented public assets. Exclude content-bearing telemetry and logs.
- Respect the phase requested. Phase 1 covers inspection and design only. Introduce packages, weights, application code and deployments in their scheduled phases. See [the roadmap](docs/ROADMAP.md).
- Use Python for the reproducible reference and evaluation. Use TypeScript for the browser product. Keep decoding, inference, temporal ranking and UI independently testable. Share a documented data contract and small licensed fixtures across implementations.
- Pin dependencies, model revision, tokenizer, preprocessing and graph precision together. Record sources and license terms. Keep weights, caches, personal footage and local environment files out of Git.
- Specify timestamp units, score semantics, embedding dimensions and normalization at module boundaries. Release temporary frames and model resources. Make cancellation, unsupported codecs, download failures and fallback behavior testable.
- Evaluate changes on labeled clips with held-out source videos. Record hardware, runtime, backend, dataset version, sampling settings and cold/warm conditions with each measurement. Report regressions and limitations. Label estimates and targets explicitly.
- Keep changes scoped and reviewable. Update the architecture or phase criteria when a decision changes. Report only checks that actually ran and identify any unverified runtime or deployment assumptions.
