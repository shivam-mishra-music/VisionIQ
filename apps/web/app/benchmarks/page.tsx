export const metadata = { title: "Benchmarks · VisionIQ" };

const reports = "https://github.com/shivam-mishra-music/VisionIQ/blob/main/docs/";

function ResultsTable({ headers, rows, label }: { headers: string[]; rows: string[][]; label: string }) {
  return <div className="table-scroll" role="region" aria-label={label} tabIndex={0}><table><thead><tr>{headers.map(h => <th scope="col" key={h}>{h}</th>)}</tr></thead>
    <tbody>{rows.map(([name, ...values]) => <tr key={name}><th scope="row">{name}</th>{values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody></table></div>;
}

export default function Benchmarks() {
  return <main id="content" className="shell editorial bench-route">
    <header className="page-intro"><p className="overline">Engineering / Evaluation</p><h1>Bench<em>marks.</em></h1><p className="lede">Measured on Apple M3 Pro with 18 GB unified memory. Timings and ranking comparisons come from the local validation reports.</p></header>
    <section className="measurement"><div><p className="overline">Browser inference</p><h2>Resident text latency</h2><p>FP32 text · Chrome 158 · median worker round-trip across 28 queries with the model already loaded.</p></div>
      <div className="bar-chart" aria-label="Median resident query latency">
        {[["WASM",12.25],["WebGPU",9.40]].map(([name,value]) => <div className="bar-row" key={name}><span>{name}</span><strong>{Number(value).toFixed(2)} <small>ms</small></strong><i style={{width: Number(value) / 12.25 * 100 + "%"}} /></div>)}
      </div></section>
    <nav className="jump-links" aria-label="Benchmark sections"><a href="#native">Native indexing ↓</a><a href="#browser">Browser indexing ↓</a><a href="#precision">Precision &amp; parity ↓</a></nav>
    <section className="report" id="native"><h2>Python reference</h2><p>FP32 image and text, batch four, 151 frames from the same 150.383-second clip. Warm image throughput used 16 identical decoded frames.</p>
      <ResultsTable label="Native batch-four measurements" headers={["Backend","Full index","Warm images/s","Resident query median","Peak process RSS"]} rows={[
        ["CPU","11.154 s","35.6","16.2 ms","1,260 MiB"],["MPS","11.249 s","59.0","7.4 ms","865 MiB"]]} />
      <p>The two devices agreed on the ordered frame hits and grouped peak timestamps for all 14 prompts. <a href={reports+"PHASE_2_VALIDATION.md"}>Phase 2 report ↗</a></p></section>
    <section className="report" id="browser"><h2>Browser indexing</h2><p>Phase 3 used INT8 vision and INT8 text. Both Chrome backends indexed the same 151 frames, one second apart. Each timing comes from one complete run.</p>
      <ResultsTable label="Browser indexing measurements" headers={["Backend","Frame extraction","Image inference","Full index","Warm queries, median"]} rows={[
        ["WASM","15.069 s","31.751 s","46.823 s","20.2 ms"],["WebGPU","15.105 s","32.588 s","47.695 s","40.0 ms"]]} />
      <p><a href={reports+"PHASE_3_VALIDATION.md"}>Phase 3 report ↗</a></p></section>
    <section className="report" id="precision"><h2>Text precision &amp; retrieval parity</h2><p>First demo result includes session setup from a loopback mirror. Fixed-image agreement substitutes browser text on an identical image matrix. Full-pipeline agreement also includes decoding and vision encoding.</p>
      <ResultsTable label="Precision experiment results" headers={["Backend / text","Text assets","First result","Fixed-image top 1","Full top 1","Full top-five overlap"]} rows={[
        ["WASM / INT8","66.30 MB","1.346 s","7/14","6/14","38/70"],["WASM / FP32","256.29 MB","1.920 s","14/14","7/14","47/70"],
        ["WebGPU / INT8","66.30 MB","1.418 s","10/14","7/14","41/70"],["WebGPU / FP32","256.29 MB","2.235 s","14/14","7/14","44/70"]]} />
      <p>Top-five overlap counts shared frame identities across 14 prompts. FP32 text matched all 70 fixed-image top-five entries on both backends. <a href={reports+"RELEASE_PREPARATION.md"}>Precision report ↗</a></p></section>
    <aside className="accuracy"><h2>Retrieval accuracy remains unverified.</h2><p>Parity measures agreement with the Python engine. Recall@1, Recall@5 and MRR require independently reviewed ground-truth intervals. Cosine scores express similarity, and absent concepts can still produce a top-ranked frame.</p></aside>
  </main>;
}
