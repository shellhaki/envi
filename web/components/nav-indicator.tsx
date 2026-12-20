"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";

// Keep a single highlight mounted so interrupted transitions continue from
// their current position. The active link styles also work before hydration.
export default function NavIndicator() {
  const path = usePathname();
  const marker = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = marker.current;
    const nav = el?.parentElement;
    if (!nav || !el) return;
    const active = nav.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!active) {
      delete nav.dataset.tracking;
      return;
    }

    const place = () => {
      if (!active.offsetWidth) {
        delete nav.dataset.tracking;
        return;
      }
      el.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
      el.style.width = active.offsetWidth + "px";
      el.style.height = active.offsetHeight + "px";
      nav.dataset.tracking = "true";
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    for (const child of nav.children) {
      if (child !== el) observer.observe(child);
    }
    return () => observer.disconnect();
  }, [path]);

  return <span ref={marker} className="nav-indicator" aria-hidden="true" />;
}
