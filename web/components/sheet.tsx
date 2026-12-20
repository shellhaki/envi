"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "@/components/icons";
import { leave } from "@/lib/sheet";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Visible focusables only: display:none subtrees (stepped sheet content, hidden
// mirror inputs) report tabIndex >= 0 but can never take focus, so choosing one
// as first/last would trap Tab on an element that cannot be focused.
function visibleFocusable(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);
}

function firstFocusable(dialog: HTMLElement): HTMLElement | null {
  return visibleFocusable(dialog)[0] ?? null;
}

// Incremented on every Sheet mount. A close timer left pending by a sheet that
// has already been replaced checks this and does nothing, instead of firing
// its stale onClose into the newly opened sheet.
let sheetGeneration = 0;

export function claimSheetGeneration(): number {
  return ++sheetGeneration;
}

export function isCurrentSheetGeneration(generation: number): boolean {
  return generation === sheetGeneration;
}

// Sheet: the side sheet from DESIGN.md, for a short task opened from a page (a form, a setup flow).
export default function Sheet({ title, sub, onClose, busy, children }: {
  title: string; sub?: ReactNode; onClose: () => void; busy?: boolean; children: ReactNode;
}) {
  const [generation] = useState(claimSheetGeneration);
  const close = leave(() => {
    if (isCurrentSheetGeneration(generation)) onClose();
  });
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeHandler = useRef(close);
  const busyRef = useRef(busy);
  useEffect(() => { closeHandler.current = close; });
  useEffect(() => { busyRef.current = busy; });
  // Capture the trigger before commit-time autoFocus moves focus inside the sheet,
  // so it can be restored when the sheet unmounts.
  const [returnFocus] = useState<Element | null>(() =>
    typeof document === "undefined" ? null : document.activeElement,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    // Lock background scroll and inert everything outside the sheet's ancestor
    // path (app root, sidebar, page content): aria-modal promises containment,
    // so AT browse mode and wheel/touch scroll must not reach behind it, and
    // the page behind must not scroll under the fixed backdrop. The sheet is
    // rendered in-tree (not portaled), so inert the siblings of each ancestor
    // up to <body> rather than an ancestor itself (which would inert the sheet
    // too). Prior attribute values are restored in cleanup below.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const inerted: { el: HTMLElement; inert: string | null; ariaHidden: string | null }[] = [];
    if (dialog) {
      let node: HTMLElement = dialog;
      while (node.parentElement) {
        const parent = node.parentElement;
        for (const sibling of Array.from(parent.children) as HTMLElement[]) {
          if (sibling === node) continue;
          inerted.push({ el: sibling, inert: sibling.getAttribute("inert"), ariaHidden: sibling.getAttribute("aria-hidden") });
          sibling.setAttribute("inert", "");
          sibling.setAttribute("aria-hidden", "true");
        }
        if (parent === document.body) break;
        node = parent;
      }
    }
    // Keep a child's autoFocus (e.g. a form's first field); otherwise start on
    // Close, or — when Close is disabled (busy) — the first enabled visible
    // focusable, so focus lands somewhere visible instead of on the dialog.
    if (dialog && !dialog.contains(document.activeElement)) {
      (closeRef.current && !closeRef.current.disabled ? closeRef.current : (firstFocusable(dialog) ?? dialog)).focus({ preventScroll: true });
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!busyRef.current) { e.preventDefault(); closeHandler.current(); }
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const focusable = visibleFocusable(dialogRef.current);
      if (!focusable.length) { e.preventDefault(); dialogRef.current.focus({ preventScroll: true }); return; }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus({ preventScroll: true });
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      for (const { el, inert, ariaHidden } of inerted) {
        if (inert === null) el.removeAttribute("inert"); else el.setAttribute("inert", inert);
        if (ariaHidden === null) el.removeAttribute("aria-hidden"); else el.setAttribute("aria-hidden", ariaHidden);
      }
      if (returnFocus instanceof HTMLElement && document.contains(returnFocus)) {
        returnFocus.focus({ preventScroll: true });
      }
    };
  }, [returnFocus]);

  // Busy disables Close (and often the focused action); the browser then drops
  // focus to <body>, outside the trap. Move it to the first enabled visible
  // focusable — or the dialog itself when everything is disabled, which the
  // .sheet-dialog:focus-visible ring makes visible — so focus never leaves
  // the sheet mid-task.
  useEffect(() => {
    if (!busy) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const active = document.activeElement;
    const activeDisabled = active instanceof HTMLElement && "disabled" in active && (active as HTMLButtonElement).disabled;
    if (active === document.body || active === closeRef.current || activeDisabled) {
      (firstFocusable(dialog) ?? dialog).focus({ preventScroll: true });
    }
  }, [busy]);

  return <div className="dialog-backdrop" onMouseDown={busy ? undefined : close}>
    <div ref={dialogRef} className="dialog sheet-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onMouseDown={(e) => e.stopPropagation()}>
      <header>
        <div className="sheet-head-text">
          <h2>{title}</h2>
          {sub && <p className="dialog-sub">{sub}</p>}
        </div>
        <button ref={closeRef} type="button" className="sheet-close" aria-label={`Close ${title}`} onClick={close} disabled={busy}><X width={18} height={18} aria-hidden="true" /></button>
      </header>
      <div className="dialog-body">{children}</div>
    </div>
  </div>;
}
