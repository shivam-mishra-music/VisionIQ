"use client";

import { useRef, useState, type CSSProperties } from "react";

type Frame = { name: string; src: string; alt: string; light: string; video?: string };

const frames: Frame[] = [
  { name: "Alpenglow", src: "/artwork/alpenglow.webp", light: "227 168 118", alt: "A mountaineer watches the last sunlight on a sharp alpine peak" },
  { name: "Tideline", src: "/artwork/tideline.webp", light: "107 179 174", alt: "White surf rolls onto black volcanic sand" },
  { name: "Blue hour", src: "/artwork/blue-hour.webp", light: "153 156 198", alt: "Layers of mountain ridges disappear into blue mist" },
  { name: "At the workbench", src: "/demo/workbench-00.jpg", light: "196 166 129", video: "/demo/workbench.mp4", alt: "Original animated demo of a musician holding a guitar" },
];

export function FrameDeck() {
  const [front, setFront] = useState(0);
  const [playing, setPlaying] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const advance = (direction: number) => {
    video.current?.pause();
    setPlaying(false);
    setFront(current => (current + direction + frames.length) % frames.length);
  };
  return <figure className="deck" style={{ "--key-light": frames[front].light } as CSSProperties}>
    <div className="stage-atmosphere" aria-hidden="true">
      {frames.map((frame, i) => <span key={frame.src} data-lit={i === front}
        style={{ "--scene-light": frame.light, "--scene-still": `url("${frame.src}")` } as CSSProperties} />)}
    </div>
    <div className="camera-field" data-depth-stage>
      <div className="stage-floor" aria-hidden="true" />
      <div className="camera-rig">
        {frames.map((frame, i) => <div key={frame.src} className="film-plane" data-layer={(i - front + frames.length) % frames.length} aria-hidden={i !== front}>
          <img alt={frame.alt} src={frame.src} fetchPriority={i === 0 ? "high" : "auto"} width="900" height="600" />
          {frame.video && i === front && <video ref={video} muted playsInline preload="none" poster={frame.src} src={frame.video} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} aria-label="Original workbench video preview" />}
          <div className="plane-overlay"><span className="viewfinder" /><span className="film-title">{frame.name}</span></div>
        </div>)}
      </div>
    </div>
    <figcaption><div aria-live="polite"><span className="frame-counter">{String(front + 1).padStart(2, "0")} <b>/ 04</b></span> {frames[front].video ? "Studio demo clip" : "Editorial still"}</div>
      <div className="shuttle">
        {frames[front].video && <button className="deck-play" onClick={() => {
          if (playing) video.current?.pause();
          else void video.current?.play().catch(() => setPlaying(false));
        }}>{playing ? "Pause clip" : "Play clip"}</button>}
        <button aria-label="Previous still" onClick={() => advance(-1)}>←</button><button aria-label="Next still" onClick={() => advance(1)}>→</button></div>
    </figcaption>
  </figure>;
}
