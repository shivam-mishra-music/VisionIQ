"use client";

import { useEffect } from "react";

// Analytic critically damped spring. A missed frame changes elapsed time, not stiffness.
function step(axis: { position: number; velocity: number; target: number }, dt: number) {
  const frequency = 13;
  const offset = axis.position - axis.target;
  const slope = axis.velocity + frequency * offset;
  const decay = Math.exp(-frequency * dt);
  axis.position = axis.target + (offset + slope * dt) * decay;
  axis.velocity = (axis.velocity - frequency * slope * dt) * decay;
  if (Math.abs(axis.position - axis.target) < .006 && Math.abs(axis.velocity) < .06) {
    axis.position = axis.target;
    axis.velocity = 0;
  }
}

export function PageMotion() {
  useEffect(() => {
    const stage = document.querySelector<HTMLElement>("[data-depth-stage]");
    const camera = document.querySelector<HTMLElement>("[data-camera]");
    const story = document.querySelector<HTMLElement>("[data-story]");
    if (!stage || !camera || !story) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const yaw = { position: 0, velocity: 0, target: 0 };
    const pitch = { ...yaw };
    const visible = new Set<Element>();
    let raf = 0;
    let lastTick = 0;
    let measure = true;
    let stageRect: DOMRect | undefined;

    const tick = (time: number) => {
      raf = 0;
      if (!visible.size || reduced.matches || document.hidden) return;
      if (measure) {
        measure = false;
        const heroBox = camera.getBoundingClientRect();
        stageRect = stage.getBoundingClientRect();
        const strip = story.getBoundingClientRect();
        camera.style.setProperty("--travel", String(Math.max(0, Math.min(1, -heroBox.top / heroBox.height))));
        story.style.setProperty("--travel", String(Math.max(0, Math.min(1, (innerHeight - strip.top) / (innerHeight + strip.height)))));
      }
      if (!visible.has(camera)) return;
      const dt = lastTick ? Math.min((time - lastTick) / 1000, .064) : 1 / 60;
      step(yaw, dt);
      step(pitch, dt);
      stage.style.setProperty("--yaw", yaw.position.toFixed(3) + "deg");
      stage.style.setProperty("--pitch", pitch.position.toFixed(3) + "deg");
      if (yaw.position !== yaw.target || pitch.position !== pitch.target || yaw.velocity || pitch.velocity) {
        lastTick = time;
        raf = requestAnimationFrame(tick);
      } else lastTick = 0;
    };

    const schedule = () => {
      if (!raf && visible.size && !reduced.matches && !document.hidden) raf = requestAnimationFrame(tick);
    };
    const layout = () => { measure = true; schedule(); };
    const reset = () => { yaw.target = pitch.target = 0; schedule(); };
    const suspend = () => {
      cancelAnimationFrame(raf);
      raf = lastTick = 0;
      yaw.target = yaw.position = yaw.velocity = 0;
      pitch.target = pitch.position = pitch.velocity = 0;
      stage.style.removeProperty("--yaw");
      stage.style.removeProperty("--pitch");
      layout();
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
        entry.target.toggleAttribute("data-visible", entry.isIntersecting);
        if (entry.target === story && entry.isIntersecting) story.setAttribute("data-entered", "");
      }
      layout();
    });
    observer.observe(camera);
    observer.observe(story);
    const pointer = (event: PointerEvent) => {
      if (reduced.matches || event.pointerType !== "mouse" || !stageRect) return;
      yaw.target = ((event.clientX - stageRect.left) / stageRect.width - .5) * 13;
      pitch.target = ((event.clientY - stageRect.top) / stageRect.height - .5) * -9;
      schedule();
    };
    stage.addEventListener("pointermove", pointer, { passive: true });
    stage.addEventListener("pointerleave", reset);
    window.addEventListener("scroll", layout, { passive: true });
    window.addEventListener("resize", layout);
    reduced.addEventListener("change", suspend);
    document.addEventListener("visibilitychange", suspend);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      stage.removeEventListener("pointermove", pointer);
      stage.removeEventListener("pointerleave", reset);
      window.removeEventListener("scroll", layout);
      window.removeEventListener("resize", layout);
      reduced.removeEventListener("change", suspend);
      document.removeEventListener("visibilitychange", suspend);
    };
  }, []);
  return null;
}
