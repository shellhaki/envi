"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import LogoutButton from "./logout-button";

// The profile row is the only account control in the sidebar foot: clicking
// it opens Settings and Sign out, instead of separate gear/sign-out rows.
export default function ProfileMenu({ name, email, initials, variant = "sidebar", expanded = false }: { name: string; email: string; initials: string; variant?: "sidebar" | "rail" | "topbar"; expanded?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open ]);

  return (
    <div className={"profile-menu profile-" + variant + (expanded ? " expanded" : "")} ref={root}>
      {open && (
        <div className="profile-menu-popup" role="menu" aria-label="Account">
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)}>
            <Settings aria-hidden="true" /><span>Settings</span>
          </Link>
          <LogoutButton />
        </div>
      )}
      <button ref={trigger} type="button" className="user-chip" title={email}
        aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${email}`}
        onClick={() => setOpen(!open)}>
        <span className="avatar" aria-hidden="true">{initials}</span>
        {variant !== "topbar" && <span className="user-meta"><strong>{name}</strong><small>{email}</small></span>}
      </button>
    </div>
  );
}
