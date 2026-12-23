"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import Avatar from "./avatar";
import LogoutButton from "./logout-button";

// The profile row is the only account control in the sidebar foot: clicking
// it opens Settings and Sign out, instead of separate gear/sign-out rows.
export default function ProfileMenu({ name, email, initials, picture, variant = "sidebar", expanded = false }: { name: string; email: string; initials: string; picture?: string | null; variant?: "sidebar" | "rail" | "topbar"; expanded?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = root.current?.querySelectorAll<HTMLElement>(".profile-menu-popup [role=menuitem]");
    items?.[0]?.focus({ preventScroll: true });
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (items?.length && ["ArrowDown","ArrowUp","Home","End"].includes(event.key)) {
        event.preventDefault();
        const index = Array.from(items).findIndex(item => item === document.activeElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
          (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next].focus();
      }
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open ]);

  return (
    <div className={"profile-menu profile-" + variant + (expanded ? " expanded" : "")} ref={root}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <button ref={trigger} type="button" className="user-chip" title={email}
        aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${email}`}
        onClick={() => setOpen(!open)}>
        <Avatar picture={picture} initials={initials} />
        {variant !== "topbar" && <span className="user-meta"><strong>{name}</strong><small>{email}</small></span>}
      </button>
      {open && (
        <div className="profile-menu-popup" role="menu" aria-label="Account">
          <Link role="menuitem" href="/dashboard/account" onClick={() => setOpen(false)}>
            <Settings aria-hidden="true" /><span>Settings</span>
          </Link>
          <LogoutButton menuItem />
        </div>
      )}
    </div>
  );
}
