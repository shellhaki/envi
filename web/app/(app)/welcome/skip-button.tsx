"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { afterSetup } from "@/lib/coupon";

// Skipping finishes onboarding: the welcome screen never gates again.
export default function SkipButton({ billing }: { billing?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function skip() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/envi/me/onboarded", { method: "POST" });
      if (!response.ok) {
        setError("Couldn't save that. Try again.");
        setBusy(false);
        return;
      }
      router.push(afterSetup());
      router.refresh();
    } catch {
      setError("Couldn't reach Envi. Check your connection and try again.");
      setBusy(false);
    }
  }
  return (
    <span className="welcome-skip">
      {error ? <span className="form-error" id="skip-error" role="alert">{error}</span> : null}
      <button type="button" className="link-button" onClick={skip} disabled={busy} aria-busy={busy} aria-describedby={error ? "skip-error" : undefined}>
        {busy ? "Saving…" : "Skip for now"}
      </button>
      {billing ? <span className="welcome-hint">You can add a payment method later in Billing.</span> : null}
    </span>
  );
}
