"use client";

import { useEffect, useRef } from "react";

export default function EmberWaves() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let frame = 0;
    let previous = 0;
    let time = 0;

    const draw = (now: number) => {
      if (previous) time += Math.min(now - previous, 50) / 1000;
      previous = now;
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
      frame = requestAnimationFrame(draw);
    };

    const sync = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (reduced.matches) delete canvas.dataset.moving;
      else if (visible && !document.hidden && canvas.width) frame = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(([entry]) => {
      const scale = Math.min(window.devicePixelRatio, 2);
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
    resize.observe(canvas);
    viewport.observe(canvas);
    reduced.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      viewport.disconnect();
      reduced.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return <canvas className="dp-strands" ref={ref} />;
}
