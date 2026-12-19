"use client";

import { useEffect, useRef, type ReactNode } from "react";

// The server renders every chapter in reading order. Animation is optional.
export default function ScrollStory({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = root.current;
    if (!container || !("IntersectionObserver" in window)) return;

    const reveal = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.remove("awaiting-reveal");
        entry.target.classList.add("in-view");
        reveal.unobserve(entry.target);
      }
    }, { rootMargin: "0px 0px -5% 0px" });
    const blocks = container.querySelectorAll("[data-reveal]");
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const block of blocks) {
        if (block.getBoundingClientRect().top < window.innerHeight) continue;
        block.classList.add("awaiting-reveal");
        reveal.observe(block);
      }
    }

    const chapters = container.querySelectorAll<HTMLElement>(".tour-step");
    const links = container.querySelectorAll<HTMLAnchorElement>(".tour-index a");
    const track = new IntersectionObserver(() => {
      const line = window.innerHeight * 0.46;
      const current = Array.from(chapters).find((step) => step.getBoundingClientRect().bottom > line)
        ?? chapters[chapters.length - 1];
      for (const link of links) {
        if (link.hash === "#" + current?.id) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    }, { rootMargin: "-45% 0px -53% 0px" });
    chapters.forEach((step) => track.observe(step));
    return () => {
      reveal.disconnect();
      track.disconnect();
      blocks.forEach((block) => block.classList.remove("awaiting-reveal", "in-view"));
    };
  }, []);

  return <div className="home-story" ref={root}>{children}</div>;
}
