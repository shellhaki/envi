"use client";
import { useState } from "react";
import { LogOut } from "@/components/icons";
import { useRouter } from "next/navigation";

export default function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/logout", { method: "POST" });
      if (!res.ok) throw new Error("Sign out failed");
      router.push("/");
      router.refresh();
    } catch {
      setError("Could not sign out. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" aria-label={pending ? "Signing out" : "Sign out"} title="Sign out" disabled={pending} aria-busy={pending} onClick={signOut}>
        <LogOut aria-hidden="true" />
        <span className="logout-label">{pending ? "Signing out…" : "Sign out"}</span>
      </button>
      {error && <span className="logout-error" role="alert">{error}</span>}
    </>
  );
}
