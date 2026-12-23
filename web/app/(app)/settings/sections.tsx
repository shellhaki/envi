"use client";

import { Children, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { UserRound, ShieldCheck, KeyRound, Bot, Palette, Monitor } from "lucide-react";

const sections = [
  ["account", "Account", UserRound],
  ["security", "Security", ShieldCheck],
  ["api-keys", "API keys", KeyRound],
  ["agents", "Agents", Bot],
  ["appearance", "Appearance", Palette],
  ["device", "This device", Monitor],
] as const;

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export default function Sections({ children }: { children: ReactNode }) {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "");
  const active = Math.max(0, sections.findIndex(([id]) => id === hash));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = list.current;
    if (!bar) return;
    const item = bar.children[active] as HTMLElement;
    bar.scrollLeft = item.offsetLeft - (bar.clientWidth - item.offsetWidth) / 2;
  }, [active]);
  const panels = Children.toArray(children);
  return <>
    <div className="settings-tabs" ref={list} role="tablist" aria-label="Settings sections">
      {sections.map(([id, label, Icon], index) => (
        <button type="button" role="tab" id={"tab-" + id} key={id}
          aria-selected={active === index} tabIndex={active === index ? 0 : -1}
          aria-controls={"panel-" + id} onClick={() => { location.hash = id; }}
          onKeyDown={event => {
            const count = sections.length;
            const next = { ArrowRight: (index + 1) % count, ArrowLeft: (index + count - 1) % count,
              Home: 0, End: count - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            (list.current?.children[next] as HTMLButtonElement).focus();
            location.hash = sections[next][0];
          }}>
          <Icon aria-hidden="true" size={16} />{label}
        </button>
      ))}
    </div>
    {sections.map(([id], index) => <div key={id} role="tabpanel" id={"panel-" + id}
      aria-labelledby={"tab-" + id} tabIndex={0} hidden={index !== active}>
      {index === active && panels[index]}
    </div>)}
  </>;
}
