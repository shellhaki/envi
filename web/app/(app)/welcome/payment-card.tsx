"use client";
import { leaveTo } from "@/lib/redirect";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

export type PaymentState = {
  plan: string;
  status: string;
  periodEnd: string | null;
  busy: boolean;
  error: string;
  onAdd?: () => void;
};

// PaymentCardBody renders every payment-card state from plain props so the
// states are testable without fetching. PaymentCard below fetches the real
// overview and hands it over with the checkout handler.
export function PaymentCardBody({ plan, status, periodEnd, busy, error, onAdd }: PaymentState) {
  if (plan === "team" && status === "trialing") {
    return (
      <section className="panel">
        <div className="panel-head"><h2>First month free</h2></div>
        <p className="welcome-hint">
          Your trial runs{periodEnd ? ` until ${new Date(periodEnd).toLocaleDateString(undefined, { month: "long", day: "numeric" })}` : ""}, then Team renews on your card.
          {" "}<Link className="text-link" href="/dashboard/billing">Manage billing</Link>
        </p>
      </section>
    );
  }
  if (plan === "team") {
    return (
      <section className="panel">
        <div className="panel-head"><h2>First month free</h2></div>
        <p className="welcome-hint">
          You&apos;re on Team. <Link className="text-link" href="/dashboard/billing">Manage billing</Link>
        </p>
      </section>
    );
  }
  return (
    <section className="panel">
      <div className="panel-head"><h2>First month free</h2></div>
      <p className="welcome-hint">
        Add a payment method and get your first month of Team free. Nothing is charged today;
        the card is only billed if you stay on after the trial.
      </p>
      {error ? <p className="form-error">{error}</p> : null}
      <button type="button" className="button accent" disabled={busy} onClick={onAdd}>
        {busy ? "Working…" : "Add a payment method"}
      </button>
    </section>
  );
}

export default function PaymentCard() {
  const [overview, setOverview] = useState<{ plan: string; subscription_status: string; current_period_end: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/envi/billing");
      const body = await response.json().catch(() => ({}));
      if (!response.ok) return; // billing is optional on the welcome screen; skip quietly
      setOverview({
        plan: body.account.plan,
        subscription_status: body.account.subscription_status,
        current_period_end: body.account.current_period_end,
      });
    } catch {
      // Offline or unreachable: the welcome screen still works without the card.
    }
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(id);
  }, [load]);

  async function add() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/envi/billing/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error ?? "Something went wrong.");
        setBusy(false);
        return;
      }
      if (body.url && leaveTo(body.url)) return;
      await load();
      setBusy(false);
    } catch {
      setError("Couldn't reach Envi. Check your connection and try again.");
      setBusy(false);
    }
  }

  if (!overview) return null;
  return (
    <PaymentCardBody
      plan={overview.plan}
      status={overview.subscription_status}
      periodEnd={overview.current_period_end}
      busy={busy}
      error={error}
      onAdd={add}
    />
  );
}
