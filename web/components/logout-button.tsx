"use client";
import { useNotify } from "@/components/toast";
import { useState } from "react";
import { LogOut } from "@/components/icons";

export default function LogoutButton({ menuItem = false }: { menuItem?: boolean }) {
  const [pending, setPending] = useState(false);
  const notify = useNotify();

  async function signOut() {
    if (pending) return;
    setPending(true);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Sign out failed");
      // A full page load: signing in may live on another site, which the client router can't open.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    } catch {
      notify("Could not sign out. Try again.", "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" role={menuItem ? "menuitem" : undefined} aria-label={pending ? "Signing out" : "Sign out"} title="Sign out" disabled={pending} aria-busy={pending} onClick={signOut}>
        <LogOut aria-hidden="true" />
        <span className="logout-label">{pending ? "Signing out…" : "Sign out"}</span>
      </button>
    </>
  );
}
