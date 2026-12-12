# Phase 4 frontend and workspace

## Launch

From the repository root, use Node 22.14+ from the 22.x series.

```sh
cd apps/web
npm ci
NEXT_TELEMETRY_DISABLED=1 npm run dev
```

Open `http://localhost:3000`. **Launch Studio** opens the pre-indexed original demo library. Enter a description or choose a suggestion and press **Search**. For your own footage, choose **Local video analysis**, select or drop a video, and choose **Index video**. Search from the same workspace. Clicking a result travels to its best sampled frame and plays through the interval end. The timeline also supports manual scrubbing and direct playback from its result markers.

Advanced settings expose WASM, WebGPU and automatic backend selection. Local indexing supports 0.5, 1, 2 and 5-second sampling intervals. Changing the interval invalidates the current index and keys persistent indexes separately. The built-in demo keeps its existing one-second index. The cache remains opt-in and can be cleared from the workspace.

The landing page requests no model or inference-runtime files. First demo search loads approximately 256 MB of FP32 text assets and 27 MB of runtime. Custom indexing loads approximately 89 MB of INT8 vision assets and the shared runtime. The first custom search then loads the FP32 text assets when needed. Progress shows asset size as reported by the loader, including cached bytes. Cancellation aborts pending frame or cache work and terminates the active worker. Successful operations keep the encoder sessions resident.

## Engineering boundaries

The browser keeps media, thumbnails, visual embeddings and queries on the device. WASM and WebGPU use the same pinned CLIP revision as Phase 3. The FP32 text graph, INT8 visual graph, precomputed demo vectors and Python reference remain unchanged. The only index-key change is exposing the sampling interval already used in the existing key. Ranking calls now use the selected interval for custom video. The product benchmark table repeats the recorded FP32 results from [release preparation](RELEASE_PREPARATION.md). It does not use Phase 4 smoke timings as benchmark data.

The original demo footage and thumbnails retain their [CC0 notice](../apps/web/public/demo/NOTICE.txt). The new landing photo is workspace artwork and never enters the demo’s search index. Geist and Geist Mono are served locally under their bundled [SIL Open Font License](../apps/web/public/fonts/OFL.txt).

## Original Phase 4 artwork

The built-in ImageGen tool produced the original landscape still. It was transcoded to WebP without changing the picture and saved in [blue-hour.webp](../apps/web/public/artwork/blue-hour.webp).

> Produce one high-quality photoreal cinematic landscape still for the hero photograph of a premium dark near-black video search product. No text, lettering, UI, markers, logos, watermarks, framing, collages or borders. Extremely wide feeling horizontal composition. Taken as a drone film still high above the Dolomites at blue hour, near-black steep rugged mountains, layers of smoky soft lavender and cool violet volumetric ground fog flowing through a deep valley, dark evergreen silhouettes, and a trace of very pale lilac ambient light in the distant sky. Editorial luxury film color grading: mostly charcoal-black, true neutral shadows, subtle violet, no neon, no pink, no colorful sunrise. The main recognizable rocky mountain ridges and fog are in the right 60 percent. The left 40 percent is naturally in much deeper near-black shadow with only subtle atmosphere so headline copy can be placed there. Strong real natural mountain texture and restrained light, dramatic still cinematic atmosphere, clarity on the right. Intended as a standalone image for a site background, 3:2 or landscape wider if possible. The hero image will be cropped to 2.4:1; keep the visual focus roughly in the middle vertically.

## Validation results

- All 10 Python tests passed with CPU pretrained inference enabled. All five TypeScript tests, type-checking and the static production export passed. MPS was unavailable in the test sandbox. Earlier benchmark results remain intact.
- Installed Chrome 158.0.8127.108 completed genuine FP32 demo search and result playback on WASM and WebGPU. Layout assertions passed at 1440, 768, 390 and 320 px. The browser observed no model or runtime requests on the landing page before the first search.
- The fresh WASM custom-video check processed the private 150.383-second clip into 151 frames in 47.038 seconds of indexing. Frame extraction took 15.294 seconds and vision inference took 31.742 seconds. The model initialized in 0.599 seconds from the loopback mirror, measured separately from indexing. Timestamps ran from 0 to 150 seconds. A reload hit IndexedDB and performed zero decoding and inference for the index. The real query results verified best-frame seeking, timeline markers and keyboard scrubbing. The benchmark page still presents Phase 3's recorded figures.
- Browser checks observed model and sample progress, cancellation during indexing, cache clearing, video replacement and invalid-file handling. The 18-second test clip produced nine samples at two-second intervals and four at five-second intervals, both with new indexes.
- The approved INT8 graph was downloaded once, verified against the pinned SHA-256, and retained in ignored local storage. FP16 remains deferred. The static export contains no private media or graph weights.
- Safari WebDriver refused to start because remote automation is disabled. Browser codec support and unlabeled retrieval accuracy remain release limitations. The browser validation used the local mirror and did not measure download times on a public origin.

## Reproduce validation

```sh
VISIONIQ_RUN_PRETRAINED=1 .venv/bin/python -m unittest discover -s evaluation/tests -v

cd apps/web
npm test
npm run check
NEXT_TELEMETRY_DISABLED=1 npm run build
python3 -m http.server 8000 --bind 127.0.0.1 --directory out
```

Chrome smoke tests use the ignored local model mirror so the pinned graphs are exercised without downloading multiple copies. Run from `apps/web` with Node 22.x. Substitute your private video path for `$VIDEO` and the earlier local Phase 2 result JSON for `$PHASE2_JSON`.

```sh
mkdir -p ../../.visioniq/phase4
node --experimental-strip-types tests/release.mjs \
  ../../.visioniq/browser-diagnostic ../../.visioniq/browser-fixtures/text.json \
  ../../.visioniq/phase4/demo.json wasm:fp32 webgpu:fp32

VISIONIQ_MODEL_MIRROR=../../.visioniq/browser-diagnostic \
  node --experimental-strip-types tests/browser.mjs \
  "$VIDEO" "$PHASE2_JSON" ../../.visioniq/phase4 wasm
```


## Earlier single-page design

The landing hero pairs large type with a tilted optical-aperture still, two floating glass panels and real demo launch actions. The analysis workspace uses lower-contrast effects and prioritizes the search field, timeline, results and status controls. Below it, an illustrated workflow explains frame sampling, vector comparison and playback. The privacy section describes local processing and opt-in index persistence. The benchmark table still uses the verified Phase 3 FP32 results and retains their loopback context.

The motion layer uses CSS transforms, opacity and small surface transitions. An IntersectionObserver triggers section entrances once and pauses the hero float when the stage leaves the viewport. The pointer effect uses a coalesced animation frame and CSS custom properties. Reduced-motion settings disable movement and smooth scrolling. There are no new dependencies, canvas or WebGL rendering, or auto-playing background videos. Two small desktop overlays use backdrop blur, which is disabled at mobile widths. The new hero image adds 58,018 bytes in WebP format. No model files are requested before the first user-initiated search or index.

The new artwork is [spectral-aperture.webp](../apps/web/public/artwork/spectral-aperture.webp), produced with the built-in ImageGen tool and then resized and encoded as WebP. The prompt was:

> Create a premium futuristic product hero illustration. Wide landscape 3:2, centered object, pure almost-black indigo background (#080812) that fades to completely dark on all edges. The object is a single photoreal 3D optical aperture sculpture: a broad halo of layered precision-cut, concentric smoked-glass and black chrome iris blades, three-quarter oblique angle so the circular iris reads as a dramatic tilted ellipse, with physical thickness and asymmetric overlap. A narrow band of iridescent cold ultraviolet, amethyst and electric blue light sweeps across the edges like light caught in real optical glass. Center is deep and dark with a soft luminous violet star point and a hint of atmospheric diffusion. Sculpture occupies about 72 percent of the image, softly suspended in the dark. Avoid stars in the background, particle noise, sunburst beams, text, letters, UI, logos, harsh neon, oversaturated colors, extra objects, or watermarks. Luxury editorial hardware launch photograph, high-end materials, strong chiaroscuro, sculptural silhouette, precise specular reflections, wide dark breathing room all sides, fine detail but restrained lighting.

For screenshot reproduction, run the demo smoke command above with `VISIONIQ_SCREENSHOTS` set to an existing ignored directory. The desktop and mobile landing captures use fresh pages with motion disabled so the illustration and UI can be inspected at rest.


### Redesign verification

Chrome 158 passed the WASM and WebGPU demo smoke tests, the 320, 390, 768 and 1440 px viewport checks, reduced-motion checks, one-time section reveals and pointer depth. The local-video WASM smoke run indexed an original 18-second clip in 4.043 seconds and produced 18 samples. Reloading reused its saved index with zero decoding or embedding work. The test also verified timeline seeking, cancellation, replacement, cache clearing, resampling and malformed-media handling. All 10 Python tests, all five TypeScript tests, type-checking and the static production build passed. These are local smoke checks. They do not supersede the recorded benchmark or establish GPU frame rates across devices.

## Multi-page product

The homepage introduces the product with three editorial stills and a manually playable excerpt from the original demo library. Select the arrows to bring each frame forward. Pointer movement rotates the camera and scrolling moves the deck and opens the sampled-frame strip. The browser uses CSS perspective and event-driven transforms. Reduced-motion mode retains a static composition. No 3D rendering library, animation package or remote font is required. The two new WebP images add about 192 KiB to the available artwork.

Studio lives at `/studio/` with its own library, search form, player, timeline, results, cache and settings. The technology route provides an explorable two-branch encoder diagram. The benchmark route cites the native reference, browser indexing and precision experiments separately. The homepage illustrations are outside both the searchable collection and the evaluation corpus.

The built-in ImageGen tool produced the two additional editorial frames. The images were resized and encoded as WebP using the existing Sharp installation. Their generation prompts follow.

- [Alpenglow](../apps/web/public/artwork/alpenglow.webp). “Original widescreen 3:2 cinematic adventure film still, no lettering or UI. A small lone mountaineer with a bright vermilion orange jacket and black backpack on a dark rocky ledge facing away, standing on the right third, looking at a monumental spire of ice and rock rising into strong golden apricot alpenglow. Layers of blue-gray mountains and low clouds, warm cream sunlit sky, analog 35mm grain, adventurous but quiet observational cinematography, sharp striking leading ridgeline and dramatic scale. Frame the silhouette of the person clearly against the lit clouds. No text, watermarks, borders or logos.”
- [Tideline](../apps/web/public/artwork/tideline.webp). “Original cinematic aerial still for an editorial nature film. Straight down view of a single long rolling wave breaking diagonally across deep dark teal ocean water onto a black volcanic sand beach. White seafoam delicate fractal lace, wind lines on water, elegant and dramatic restrained aqua, ivory and obsidian palette, natural photographic detail, subtle grain. Wide landscape 3:2 composition. No people, lettering, logos or overlay.”

### Local acceptance checks

Use the reproduction commands above with the current release harness. Set `VISIONIQ_SCREENSHOTS` to an existing ignored directory to capture all four production routes on desktop and mobile. The route harness checks direct loads, refreshes, responsive widths, in-document history, pointer and scroll motion, reduced motion, diagram selection, explicit preview playback, model requests and genuine search. Its model mirror is for local verification. The prototype still uses public pinned model assets in normal operation.

The final production export contained all four route indexes and the two original demo videos. Installed Chrome 158.0.8127.108 passed direct navigation, reload, client-side back and forward, manual clip playback and inference-worker disposal on leaving Studio. Responsive checks covered 320, 390, 768 and 1440 px. Desktop and mobile screenshots were visually inspected. The trace recorded zero runtime or model requests before the first Studio search. Demo retrieval and interval playback succeeded on both WASM and WebGPU. Fresh WASM custom indexing of the 18-second workbench clip produced 18 frames in 4.225 s. Reload used its saved index with zero decoding and embedding time. Cancellation, cache clearing, video replacement, resampling and malformed-video checks passed. Five TypeScript tests, ten Python tests including pretrained CPU inference, type-checking and the local static build passed. Safari was outside this run. Benchmark values on the product page continue to come from the Phase 2 and 3 reports.

### Files in the route redesign

| Area | Files relative to the repository |
| --- | --- |
| App Router and shared design | `apps/web/next.config.ts`, `apps/web/app/layout.tsx`, `apps/web/app/navigation.tsx`, `apps/web/app/template.tsx`, `apps/web/app/style.css`, `apps/web/app/product.css` |
| Homepage | `apps/web/app/page.tsx`, `apps/web/app/frame-deck.tsx`, `apps/web/app/page-motion.tsx`, `apps/web/public/artwork/alpenglow.webp`, `apps/web/public/artwork/tideline.webp` |
| Studio | `apps/web/app/studio/page.tsx`, `apps/web/app/studio/studio.tsx` |
| Engineering pages | `apps/web/app/technology/page.tsx`, `apps/web/app/technology/pipeline.tsx`, `apps/web/app/benchmarks/page.tsx` |
| Acceptance harness | `apps/web/tests/release.mjs`, `apps/web/tests/browser.mjs` |
| Documentation | `README.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/PHASE_4_UX.md` |

The previous single-page composition in `apps/web/app/product-sections.tsx` was retired. The existing standalone player and inference modules are reused in Studio.

### Spatial composition and lighting refinement

The homepage reuses each selected still as a masked, low-contrast background. Its warm or cool key light also colors the surface below the film deck. The foreground, middle and rear frames use separate positions, rotations and depths. Their edge highlights, partial occlusion and shadows retain the order of the stack even with motion disabled. The headline, typefaces, four routes and original media library carry over from the previous design.

A critically damped spring follows mouse position. Its update uses elapsed time and retains velocity when the pointer changes direction. The loop stops at rest, skips offscreen work and cancels when the route unmounts. CSS handles the gentle float, card transitions and crossfading light. Reduced motion removes movement and changes lighting immediately on selection. The technology diagram, benchmark bars and Studio toolbar use static edge lighting. The video preview retains its source colors.

The refinement adds no packages or artwork files. Switching scenes briefly composites overlapping background layers, and visible cards use compositor resources while floating. In two short carousel checks on the M3 Pro, headless Chrome 158 observed a median requestAnimationFrame interval of 16.7 ms, with p95 values of 16.8 and 16.7 ms. These are main-thread scheduling observations from a desktop browser. GPU frame time, power consumption and physical mobile-device performance were outside this run.

The four production routes passed direct load, refresh and history checks. Screenshots were inspected at 1440 and 390 px, including the amber and teal lighting states. Layout checks also passed at 768 and 320 px. The browser verified reduced motion, spring recentering, active lighting after rapid selection, and zero model/runtime requests before Studio search. Genuine demo retrieval and playback passed on WASM and WebGPU using the local asset mirror. All ten Python tests and five TypeScript tests passed, along with type-checking and the static build.
