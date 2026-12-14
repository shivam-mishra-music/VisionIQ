import Link from "next/link";
import { Theater } from "./theater";
import "./cinema.css";

export default function Home() {
  return <main id="content" className="experience">
    <Theater />
    <div className="chapters">
      <section id="gallery" className="chapter intro">
        <div className="copy">
          <p className="cue">On-device video intelligence</p>
          <h1>See beyond<br /><em>the frame.</em></h1>
          <p>Search your videos in natural language.<br />Jump to matching moments in your browser.</p>
          <Link href="/studio" prefetch={false} className="launch">Launch Studio <span aria-hidden="true">↗</span></Link>
        </div>
      </section>
      <section id="frames" className="chapter">
        <div className="copy">
          <p className="cue">Frame extraction</p>
          <h2>Every frame <em>matters.</em></h2>
          <p>VisionIQ samples your video and keeps each frame’s playback time.</p>
        </div>
        <div className="still-strip" aria-hidden="true">{[1,2,3,4,5].map(time =>
          <img key={time} src={`/artwork/transit-${time}.jpg`} alt="" />)}</div>
      </section>
      <section id="space" className="chapter">
        <div className="copy">
          <p className="cue">Conceptual visualization</p>
          <h2>Intelligence <em>within.</em></h2>
          <p>CLIP maps images and words into one shared space. Related ideas land close together.</p>
          <Link href="/technology" className="text-link">Explore the architecture <span aria-hidden="true">→</span></Link>
        </div>
      </section>
      <section id="query" className="chapter">
        <div className="copy">
          <p className="cue">Illustrative search</p>
          <h2>Search the <em>unseen.</em></h2>
          <p className="example"><span className="search-icon" aria-hidden="true" />A surfer inside a breaking wave</p>
        </div>
      </section>
      <section id="enter" className="chapter">
        <div className="copy">
          <p className="cue">Private by design</p>
          <h2>Enter the <em>Studio.</em></h2>
          <p>Explore the instant demo or search your own footage. Your videos and queries stay on this device.</p>
          <Link href="/studio" prefetch={false} className="launch">Launch Studio <span aria-hidden="true">↗</span></Link>
        </div>
      </section>
    </div>
  </main>;
}
