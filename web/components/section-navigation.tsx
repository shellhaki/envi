"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { navigateWorkspace } from "@/lib/workspace-navigation";
import styles from "./section-navigation.module.css";

type Item = { href: string; label: string; icon: ReactNode; active: boolean };

// Real destinations keep browser history, link sharing and modified clicks intact.
export default function SectionNavigation({ label, items }: { label: string; items: Item[] }) {
  const nav = useRef<HTMLElement>(null);
  const selected = items.find(item => item.active)?.href;
  useLayoutEffect(() => {
    const bar = nav.current;
    const active = bar?.querySelector<HTMLElement>("[aria-current]");
    if (!bar || !active) return;
    const place = () => {
      bar.style.setProperty("--start", active.offsetLeft + "px");
      bar.style.setProperty("--width", active.offsetWidth + "px");
      if (active.offsetLeft < bar.scrollLeft || active.offsetLeft + active.offsetWidth > bar.scrollLeft + bar.clientWidth) {
        bar.scrollLeft = active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2;
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(bar);
    for (const el of bar.children) observer.observe(el);
    return () => observer.disconnect();
  }, [selected]);

  return <nav className={styles.nav} aria-label={label} ref={nav}>
    {items.map(({ href, label, active, icon }) => href.startsWith("#") ? (
      <a key={href} href={href} aria-current={active ? "location" : undefined}>{icon}{label}</a>
    ) : (
      <Link key={label} href={href} aria-current={active ? "page" : undefined}
        onNavigate={event => navigateWorkspace(href, event)}>{icon}{label}</Link>
    ))}
  </nav>;
}
