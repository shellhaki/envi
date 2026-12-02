"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

// Skipping finishes onboarding: the welcome screen never gates again.
export default function SkipButton() {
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
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Couldn't reach Envi. Check your connection and try again.");
      setBusy(false);
    }
  }
  return (
    <span className="welcome-skip">
      {error ? <span className="form-error">{error}</span> : null}
      <button type="button" className="link-button" onClick={skip} disabled={busy}>
        {busy ? "Saving…" : "Skip for now →"}
      </button>
    </span>
  );
}
