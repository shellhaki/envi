"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Fingerprint, Lock } from "@/components/icons";

// Interactive demo pieces for the Envi Vault page: tabbed phone vault,
// an autofill demo and scroll reveals.
// Everything respects prefers-reduced-motion.

const TABS = [
  {
    id: "logins", label: "Logins",
    items: [
      { initial: "G", name: "Gmail", sub: "adaeze.o@gmail.com" },
      { initial: "G", name: "GTBank Internet Banking", sub: "Fingerprint unlock" },
      { initial: "J", name: "JAMB CAPS portal", sub: "adaeze.o" },
      { initial: "W", name: "Home Wi-Fi", sub: "JAMB-HOSTEL-2G" },
    ],
  },
  {
    id: "codes", label: "2FA codes",
    items: [
      { initial: "G", name: "Gmail — 482 913", sub: "Expires in 18s" },
      { initial: "B", name: "Binance — 730 204", sub: "Expires in 41s" },
      { initial: "X", name: "X (Twitter) — 119 856", sub: "Expires in 7s" },
      { initial: "L", name: "LinkedIn — 552 901", sub: "Expires in 29s" },
    ],
  },
  {
    id: "notes", label: "Notes",
    items: [
      { initial: "R", name: "Recovery key location", sub: "Envelope in study drawer" },
      { initial: "S", name: "Seed phrase reminder", sub: "Steel backup, verified yearly" },
      { initial: "L", name: "NYSC licence number", sub: "File attached" },
      { initial: "B", name: "BVN recovery steps", sub: "Updated March 2026" },
    ],
  },
] as const;

export function VaultPhoneTabs() {
  const [active, setActive] = useState(0);
  const tab = TABS[active];
  return (
    <div>
      <div className="flex gap-1.5 px-3 pt-1" role="tablist" aria-label="Vault categories">
        {TABS.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={active === i} onClick={() => setActive(i)} className="vault-category">{t.label}</button>
        ))}
      </div>
      <div className="vault-phone-items" role="tabpanel">
        {tab.items.map((item) => (
          <div key={item.name} className="vault-item">
            <span className="vault-item-icon" aria-hidden="true">{item.initial}</span>
            <span><span className="vault-item-name block">{item.name}</span><span className="vault-item-sub block">{item.sub}</span></span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AutofillDemo() {
  const [filled, setFilled] = useState(false);
  return (
    <div className="vault-share-card" aria-label="Autofill demo">
      <p className="flex items-center gap-2 text-sm font-semibold"><Lock className="h-4 w-4" aria-hidden="true" />GTBank mobile app</p>
      <div className="mt-5 space-y-3">
        <div>
          <p className="text-xs font-medium text-neutral-500">Username</p>
          <p className="mt-1.5 flex min-h-11 items-center rounded-lg border border-black/20 px-3 text-[15px]">{filled ? "adaeze.o" : <span className="text-neutral-400">Tap autofill below</span>}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-neutral-500">Password</p>
          <p className="mt-1.5 flex min-h-11 items-center rounded-lg border border-black/20 px-3 font-mono text-[15px]">{filled ? "••••••••••••" : <span className="font-sans text-neutral-400">Never typed by hand</span>}</p>
        </div>
      </div>
      {filled ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-medium"><Check className="h-4 w-4" aria-hidden="true" />Filled in under a second — fingerprint verified.</p>
      ) : (
        <button type="button" onClick={() => setFilled(true)} className="mt-5 min-h-11 w-full rounded-lg bg-black px-4 text-sm font-medium text-white transition-colors hover:bg-neutral-800"><span className="inline-flex items-center gap-2"><Fingerprint className="h-4 w-4" aria-hidden="true" />Autofill with Envi Vault</span></button>
      )}
      {filled ? <button type="button" onClick={() => setFilled(false)} className="mt-3 min-h-11 text-sm font-medium text-neutral-500 underline underline-offset-4 hover:text-black">Clear demo</button> : null}
    </div>
  );
}

export function Reveal({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Visible by default (no-JS and full-page captures stay readable); only
  // below-fold blocks are hidden on mount, then revealed on scroll into view.
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = ref.current;
    if (!el || el.getBoundingClientRect().top <= window.innerHeight) return;
    setVisible(false);
    const obs = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { setVisible(true); obs.disconnect(); }
    }, { threshold: 0.12 });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div ref={ref} style={{ opacity: visible ? 1 : 0, transform: visible ? "none" : "translateY(16px)", transition: "opacity 600ms ease, transform 600ms ease" }}>
      {children}
    </div>
  );
}
