import Link from "next/link";
import { FrameDeck } from "./frame-deck";
import { PageMotion } from "./page-motion";

export default function Home() {
  return <main id="content" className="home-route">
    <PageMotion />
    <section className="opening" data-camera>
      <div className="shell opening-grid">
        <div className="opening-copy">
          <p className="overline"><span className="record-light" /> On-device video intelligence</p>
          <h1>Search beyond<br /><em>the frame.</em></h1>
          <p className="lede">Describe the scene you remember. VisionIQ finds the moment in your footage, right on your device.</p>
          <div className="opening-actions"><Link className="action-light" prefetch={false} href="/studio">Launch Studio <span>↗</span></Link>
            <Link className="text-link" href="/technology">Explore the engine <span>→</span></Link></div>
        </div>
        <FrameDeck />
      </div>
    </section>
    <div className="shell">
      <div className="film-rule"><span>VISIONIQ <b>/</b> VISUAL SEARCH</span><i /><a href="#workflow">Scroll to explore ↓</a></div>
      <section className="story" id="workflow" data-story>
        <div className="story-copy"><p className="overline">Inside the workflow</p>
          <h2>Footage becomes<br /><em>searchable.</em></h2>
          <p className="lede">Sample frames carry their original timestamps. Describe a visual detail, compare it to those frames, and jump to the matching interval.</p>
          <Link className="text-link" href="/technology">Trace the pipeline <span>→</span></Link>
        </div>
        <figure className="story-strip"><div>{["00","06","12"].map(t => <figure key={t}>
          <img loading="lazy" width="176" height="99" src={'/demo/workbench-' + t + '.jpg'} alt={'Workbench demo at ' + t + ' seconds'} /><figcaption>00:{t}</figcaption>
        </figure>)}</div><figcaption>At the workbench <span>Original demo · sampled frames</span></figcaption></figure>
      </section>
      <aside className="closing"><div><p className="overline">Private by design</p><h2>Your footage stays here.</h2><p>Video, queries and results stay in the browser. Save an index locally when you want to return to it.</p></div>
        <Link className="text-link" href="/benchmarks">Read the benchmarks <span>↗</span></Link></aside>
    </div>
  </main>;
}
