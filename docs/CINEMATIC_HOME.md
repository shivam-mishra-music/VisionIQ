# VisionIQ cinematic homepage

The recurring visual is a corridor of suspended screens above a reflective floor. A central sightline leaves space for readable HTML. Native scroll moves in either direction and chapter links allow direct jumps.

| Chapter | Camera and picture | Light |
| --- | --- | --- |
| See beyond | Dolly into a wide gallery between near portrait and landscape screens. Glimpse the two original motion loops deeper inside. | Ice-blue skylight and amber spill |
| Every frame matters | Pass the near screens. Unfold five samples from the transit animation across the camera path. | Warm projected light |
| Intelligence within | Push through the samples as points break from the image planes into distinct spatial clusters. | Forest and glacial green |
| Search the unseen | Move toward the surf image as other frames retreat. An illustrative query connects words to the scene. | Ocean cyan |
| Enter the Studio | The gallery converges on the distant horizon around an open path into Studio. | Titanium and frost |

## Rendering contract

A route-local client lazily imports Three.js, GSAP and ScrollTrigger. One perspective camera, one WebGL2 renderer and one animation loop own the scene. A scroll track drives a reversible timeline. The camera has a damped pointer offset. Screen meshes, floor reflections, haze and point clouds share a clock. Direct scene ownership avoids adding a second React renderer and a separate postprocessing pipeline. The fragment shaders approximate light scatter, rim highlights and reflected light. Overlaid HTML owns headings, links and accessible navigation.

The static reading path uses the same text and local imagery for reduced motion, failed WebGL initialization or context loss. Leaving the route releases resources. Only Studio creates the CLIP worker. The particle clusters and query sequence are illustrative and use no model or private data.

## Sources and implementation

The rendering bundle uses [Three.js 0.180.0](https://github.com/mrdoob/three.js/blob/r180/LICENSE) under MIT and [GSAP 3.13.0 with ScrollTrigger](https://gsap.com/standard-license/) under the GSAP standard license. The renderer caps pixel ratio at 1.5 and limits its drawing buffer to about 2.4 megapixels. It reduces resolution when slow frames persist. Small screens and devices reporting four or fewer hardware threads start with fewer points. Video textures have still posters for blocked autoplay. The gallery pauses media and drawing on tab hide.

All new gallery files are under `apps/web/public/artwork/`. The original 480 × 270 transit and aurora loops were synthesized with NumPy and encoded locally in H.264 with FFmpeg. Each has 192 silent frames at 24 fps. Transit uses a moving occluder, a radial corona and a star field. Aurora lights vary along three luminous bands over procedural ridges. FFmpeg extracted the five transit samples and aurora poster. None of these assets enter the Studio demo index.

The built-in ImageGen tool produced a contact sheet. Sharp separated the four quadrants and encoded `orbit.webp`, `forest.webp`, `surf.webp` and `rain.webp`. The other landscape stills come from the [earlier artwork](PHASE_4_UX.md). The generation prompt follows.

> A film contact sheet, exactly four separate full-bleed cinematic stills tiled as a perfect 2 by 2 grid, no margins or lines, equal quadrants with clean cut, wide 16:9 total landscape aspect. No lettering, no logos or typography. Each panel is a different scene in the same live-action photographic adventure anthology shot on anamorphic film with rich deep shadows, vivid atmospheric highlights, professional art direction and scale. Top left: striking medium closeup side profile of an adult female astronaut inside an illuminated glass bubble helmet looking to the right, blue glacial light reflected on glass with a few warm highlights on the face, spacesuit, mysterious dark background, helmet centered. Top right: an aerial drone shot of a winding river running through an expansive misty dense evergreen pine forest at dawn, low amber sun cutting through the trees. Bottom left: silhouette of a lone surfer riding inside an enormous curling translucent turquoise wave with a white crest at sunrise, dynamic action shot. Bottom right: cinematic wide nighttime shot in a dense urban neon Tokyo alleyway in the rain, silhouette of a pedestrian with umbrella small in the center, bokeh of red lanterns, blue lights, wet pavement reflections. No legible text, no caption, no film frame borders, no gutters.

## Reproduction

Use Node 22.x in `apps/web/`. Run `npm ci`, `npm test`, `npm run build` and `npm run check`. Serve `out/` at its root. The local [release harness](../apps/web/tests/release.mjs) uses the existing ignored model mirror and text fixture as described in the [Phase 4 guide](PHASE_4_UX.md). Set `VISIONIQ_SCREENSHOTS` to an ignored local directory to record all five chapters at 1440 and 390 pixels. The PNG homepage captures show the reduced-motion path. The JPEG chapter captures show live WebGL.

## Local production checks

On an Apple M3 Pro with 18 GB unified memory, headless Chrome 158.0.8127.108 ran the static export twice, once for each Studio backend. Chrome ran with `--enable-unsafe-webgpu`. Both visits used WebGL2 on the homepage. At 1440 × 950, 60 animation callback intervals per visit had a median of 16.7 ms and a 95th percentile of 16.8 ms. During scripted scrolling, 120 intervals per visit with observed WebGL draw submissions had a median of 16.7 ms and a 95th percentile of 16.7–16.8 ms. These measure browser scheduling. GPU execution time and physical display frame delivery were not measured.

Both runs verified pause and resume by counting draw submissions, context release on navigation, history, four directly accessible routes, reduced motion, simulated WebGL2 unavailability and no model or runtime requests before Studio search. Layout checks covered widths of 320, 390, 768 and 1440 pixels. Visual review covered live WebGL at 390 × 844 and 1440 × 900 and three intermediate desktop scroll positions. Safari and physical phones remain untested.

Each fresh browser used the local model mirror, the pre-indexed demo and FP32 text. The following single-run timings include startup effects and do not establish backend speed or retrieval accuracy. They exclude public network transfer.

| Studio backend | Load | First query | Click to ranked results |
| --- | ---: | ---: | ---: |
| WASM | 1471.4 ms | 45.8 ms | 2117.1 ms |
| WebGPU | 1652.7 ms | 487.3 ms | 2731.2 ms |

In a separate WASM custom-video check, the 18-second workbench clip produced 18 samples in 4078.5 ms of indexing. Its cache hit required zero frame decoding or embedding work. The Python and browser model implementations and the published benchmark tables remain unchanged.
