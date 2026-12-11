"use client";
import { type ReactNode } from "react";
import { leave } from "@/lib/sheet";

// Sheet: the side sheet from DESIGN.md, for a short task opened from a page (a form, a setup flow).
export default function Sheet({ title, sub, onClose, busy, children }: {
  title: string; sub?: ReactNode; onClose: () => void; busy?: boolean; children: ReactNode;
}) {
  const close = leave(onClose);
  return <div className="dialog-backdrop" onMouseDown={busy ? undefined : close}>
    <div className="dialog" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
      <header><h2>{title}</h2><button type="button" aria-label="Close" onClick={close} disabled={busy}>×</button></header>
      {sub && <p className="dialog-sub">{sub}</p>}
      {children}
    </div>
  </div>;
}
