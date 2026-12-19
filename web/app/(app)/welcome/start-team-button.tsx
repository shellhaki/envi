"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { isPaystackCheckoutUrl, leaveTo } from "@/lib/redirect";

// Start Team by paying the first month: POST /billing/team returns the Paystack checkout
// (USD: save-card, no charge; NGN: the discounted first month, card saved
// while paying). On any failure the user still gets to the billing page.
export default function StartTeamButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    try {
      const response = await fetch("/api/envi/billing/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.url && isPaystackCheckoutUrl(body.url) && leaveTo(body.url)) return;
    } catch {}
    router.push("/dashboard/billing");
  }
  return (
    <button type="button" className="button accent" disabled={busy} onClick={() => void start()}>
      {busy ? "Opening…" : "Add your card — first month free"}
    </button>
  );
}
