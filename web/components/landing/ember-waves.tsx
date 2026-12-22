"use client";

import { useEffect, useRef } from "react";

// The hero strands animate on a canvas over an identical static SVG. On
// low-end devices the canvas was the landing page's main cost: 58 dotted
// beziers repainted every frame at up to 2x device pixels, competing with
// scroll. The animation now adapts instead of assuming a fast device:
// capable hardware keeps the same motion (capped at 30fps, which the slow
// waves cannot be told apart from 60), weak hardware or data saver keeps
// the static SVG, and a device that starts animating but cannot hold the
// frame budget falls back to the static strands mid-flight. The picture
// is the same in every case; only the motion is conditional.

export function shouldAnimateStrands(signals: {
  reducedMotion?: boolean;
  saveData?: boolean;
  hardwareConcurrency?: number;
  deviceMemory?: number;
}) {
  if (signals.reducedMotion || signals.saveData) return false;
  if (signals.hardwareConcurrency !== undefined && signals.hardwareConcurrency <= 2) return false;
  if (signals.deviceMemory !== undefined && signals.deviceMemory <= 1) return false;
  return true;
}

export function canvasScale(devicePixelRatio: number, cssWidth: number) {
  // Dotted strands gain nothing from full retina resolution; the dashboard
  // window in front of them is real DOM and stays sharp.
  return Math.min(devicePixelRatio || 1, cssWidth <= 900 ? 1.25 : 1.5);
}

export function strandsTooSlow(frameMs: number[]) {
  if (frameMs.length < 30) return false;
  const sorted = [...frameMs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] > 50;
}

const FRAME_MS = 1000 / 30;

export default function EmberWaves() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean };
      deviceMemory?: number;
    };
    let visible = false;
    let scrolling = false;
    let degraded = false;
    let started = false;
    let frame = 0;
    let previous = 0;
    let lastDraw = 0;
    let time = 0;
    const frameTimes: number[] = [];

    const canAnimate = () => !degraded && shouldAnimateStrands({
      reducedMotion: reduced.matches,
      saveData: nav.connection?.saveData,
      hardwareConcurrency: nav.hardwareConcurrency,
      deviceMemory: nav.deviceMemory,
    });

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - lastDraw < FRAME_MS) return;
      if (previous) {
        const delta = now - previous;
        time += Math.min(delta, 50) / 1000;
        // Judge the device on real frame intervals after the first second;
        // if it cannot keep up, hand back to the static SVG for good.
        if (time > 1 && frameTimes.length < 60) {
          frameTimes.push(delta);
          if (strandsTooSlow(frameTimes)) {
            degraded = true;
            cancelAnimationFrame(frame);
            delete canvas.dataset.moving;
            return;
          }
        }
      }
      previous = now;
      lastDraw = now;
      const gain = Math.min(time, 1);
      ctx.clearRect(0, 0, 1200, 440);
      ctx.beginPath();
      // Start at each outer edge so changing arc lengths don't slide the dots.
      // The dashboard covers the middle of the strands.
      for (let i = 0; i < 58; i++) {
        const left = time * .82 - i * .065;
        const right = time * .71 + i * .074;
        ctx.moveTo(-10, 25 + i * 6 + gain * 17 * Math.sin(left));
        ctx.bezierCurveTo(170, 5 + i * 2 + gain * 39 * Math.sin(left - 1.4),
          200, 310 - i * 3 + gain * 28 * Math.sin(left - 2.8), 420, 310);
        ctx.moveTo(1210, 78 + i * 4 + gain * 24 * Math.sin(right));
        ctx.bezierCurveTo(1070, 15 + i * 6 + gain * 42 * Math.sin(right - 1.6),
          1040, 50 + gain * 31 * Math.sin(right - 2.7), 890, 235);
      }
      ctx.stroke();
      if (!canvas.hasAttribute("data-moving")) canvas.dataset.moving = "";
    };

    const sync = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      lastDraw = 0;
      if (!canAnimate()) delete canvas.dataset.moving;
      else if (started && visible && !scrolling && !document.hidden && canvas.width) {
        frame = requestAnimationFrame(draw);
      }
    };
    const resize = new ResizeObserver(([entry]) => {
      const scale = canvasScale(window.devicePixelRatio, entry.contentRect.width);
      canvas.width = Math.round(entry.contentRect.width * scale);
      canvas.height = Math.round(entry.contentRect.height * scale);
      ctx.setTransform(canvas.width / 1200, 0, 0, canvas.height / 440, 0, 0);
      ctx.setLineDash([.1, 5]);
      ctx.lineCap = "round";
      ctx.lineWidth = 2;
      const style = getComputedStyle(canvas);
      const gradient = ctx.createLinearGradient(0, 0, 0, 370);
      gradient.addColorStop(0, style.getPropertyValue("--accent-soft"));
      gradient.addColorStop(.45, style.getPropertyValue("--accent"));
      gradient.addColorStop(1, style.getPropertyValue("--accent-deep"));
      ctx.strokeStyle = gradient;
      sync();
    });
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    // Scrolling is the interaction low-end devices feel most; the strands
    // freeze (last frame stays painted) until the scroll settles.
    let scrollTimer = 0;
    const onScroll = () => {
      if (!scrolling) { scrolling = true; sync(); }
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => { scrolling = false; sync(); }, 150);
    };
    // Start after the browser is idle so the animation never competes with
    // hydration or first paint; the static SVG covers the gap.
    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const idle = idleWindow.requestIdleCallback
      ? idleWindow.requestIdleCallback(() => { started = true; sync(); }, { timeout: 2000 })
      : window.setTimeout(() => { started = true; sync(); }, 350);
    resize.observe(canvas);
    viewport.observe(canvas);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(scrollTimer);
      if (idleWindow.cancelIdleCallback) idleWindow.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      resize.disconnect();
      viewport.disconnect();
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return <canvas className="dp-strands" ref={ref} />;
}
