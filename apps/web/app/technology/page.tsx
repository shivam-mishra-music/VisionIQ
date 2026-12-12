import Link from "next/link";
import { Pipeline } from "./pipeline";

export const metadata = { title: "Technology · VisionIQ" };

export default function Technology() {
  return <main id="content" className="shell editorial">
    <header className="page-intro"><p className="overline">Technology</p><h1>Inside the <em>engine.</em></h1>
      <p className="lede">Two encoders translate pictures and language into a shared space. Follow a frame and a query from input to playback.</p></header>
    <Pipeline />
    <section className="field-notes"><h2>Execution notes</h2><div>
      <details open><summary>Mixed precision</summary><p>Custom video uses an INT8 vision graph to limit download size. FP32 text preserved the Python text rankings on fixed browser image vectors in the measured experiment. The demo ships with compatible FP32 reference image vectors.</p></details>
      <details><summary>ONNX, WebGPU and WASM</summary><p>Transformers.js runs the pinned ONNX graphs in a worker. WASM is the default. WebGPU can use an available GPU adapter, with a WASM fallback. Studio keeps sessions resident across searches.</p></details>
      <details><summary>On-device storage and privacy</summary><p>The browser fetches public model files on first use. Your video, query and thumbnails stay on-device. An optional IndexedDB index includes the model version and sampling interval. Clear saved indexes in Studio settings.</p></details>
      <Link className="text-link" href="/benchmarks">Inspect measured performance <span>→</span></Link></div></section>
  </main>;
}
