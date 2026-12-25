"use client";
import { useEffect, useState } from "react";
import { useNotify } from "@/components/toast";
import { api } from "@/lib/api";
import { forgetCoupon, waitingCoupon } from "@/lib/coupon";

// The coupon panel on the billing page. A coupon link fills in the code; the person still presses Redeem.
export default function CouponForm({ onRedeemed }: { onRedeemed: () => void }) {
  const notify = useNotify();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = requestAnimationFrame(() => setCode((typed) => typed || waitingCoupon(document.cookie)));
    return () => cancelAnimationFrame(id);
  }, []);

  async function redeem(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { months } = await api<{ months: number }>("/billing/redeem", { method: "POST", body: JSON.stringify({ code }) });
      forgetCoupon();
      setCode("");
      notify(`Coupon redeemed. You got ${months} ${months === 1 ? "month" : "months"} of Team.`);
      onRedeemed();
    } catch (e) {
      const { status, message } = e as Error & { status?: number };
      if (status === 400) forgetCoupon();
      setError(status === 429 ? "Too many tries. Try again in an hour." : message || "Couldn’t redeem the coupon. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head"><h2>Coupon</h2></div>
      <form className="billing-coupon" onSubmit={redeem}>
        <input
          value={code} onChange={(e) => { setCode(e.target.value); setError(""); }} aria-label="Coupon code"
          placeholder="ENVI-XXXX-XXXX-XXXX" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} required
          aria-invalid={!!error} aria-describedby={error ? "coupon-error" : undefined}
        />
        <button className="button primary" disabled={busy || !code.trim()}>{busy ? "Redeeming…" : "Redeem"}</button>
        {error && <p className="form-error" id="coupon-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
