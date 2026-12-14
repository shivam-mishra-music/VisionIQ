"use client";

import { useEffect, useRef, useState } from "react";

const chapters = ["gallery", "frames", "space", "query", "enter"];

export function Theater() {
  const stage = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const controller = useRef<ReturnType<typeof import("./scene").mount> | null>(null);

  useEffect(() => {
    const host = stage.current!;
    const root = host.parentElement!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let generation = 0;
    const stop = () => {
      generation++;
      controller.current?.dispose();
      controller.current = null;
      root.removeAttribute("data-live");
    };
    const fallback = () => {
      root.setAttribute("data-fallback", "");
      stop();
    };
    const start = async () => {
      stop();
      root.removeAttribute("data-fallback");
      if (reduced.matches) return;
      const id = generation;
      try {
        const { mount } = await import("./scene");
        if (generation !== id) return;
        controller.current = mount(host, setActive, fallback);
        setPaused(false);
      } catch {
        if (generation === id) fallback();
      }
    };
    void start();
    reduced.addEventListener("change", start);
    return () => {
      reduced.removeEventListener("change", start);
      stop();
    };
  }, []);

  return <div ref={stage} className="theater">
    <nav className="scene-nav" aria-label="Story chapters">
      {chapters.map((id, i) => <a key={id} href={"#" + id} aria-current={active === i ? "step" : undefined}
        aria-label={["See beyond","Every frame matters","Intelligence within","Search the unseen","Enter the Studio"][i]}>
        <span>0{i + 1}</span>
      </a>)}
    </nav>
    <a className="scroll-cue" href={"#" + chapters[(active + 1) % chapters.length]}>
      {active === 4 ? "Back to start ↑" : "Scroll to explore ↓"}
    </a>
    <button className="motion-control" onClick={() => {
      controller.current?.pause(!paused);
      setPaused(!paused);
    }} aria-label={paused ? "Resume ambient motion" : "Pause ambient motion"}>
      <span className={paused ? "play-icon" : "pause-icon"} aria-hidden="true" />
    </button>
  </div>;
}
