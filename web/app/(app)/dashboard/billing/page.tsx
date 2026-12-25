"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { leaveTo } from "@/lib/redirect";
import { BillingBody, isPaystackCheckoutUrl, type Invoice, type Overview } from "./billing-body";
import CouponForm from "./coupon-form";

type PayReply = {
  charged: boolean;
  url?: string;
  invoice: Invoice;
};

export default function BillingPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [payError, setPayError] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);
  const loaded = useRef(false);
  const loadSeq = useRef(0);
  const payingRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    if (!loaded.current) setLoading(true);
    setError("");
    try {
      const data = await api<Overview>("/billing");
      if (seq !== loadSeq.current) return;
      setOverview(data);
      loaded.current = true;
    } catch (e) {
      if (seq !== loadSeq.current) return;
      setError((e as Error).message || "Couldn't load billing. Try again.");
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(id);
  }, [load]);

  async function pay(invoice: Invoice) {
    if (payingId !== null || payingRef.current !== null) return;
    payingRef.current = invoice.id;
    setPayingId(invoice.id);
    setPayError("");
    try {
      const reply = await api<PayReply>("/billing/invoices/" + encodeURIComponent(invoice.id) + "/pay", { method: "POST" });
      if (reply.url) {
        if (isPaystackCheckoutUrl(reply.url) && leaveTo(reply.url)) return;
        setPayError("Couldn't open Paystack checkout. Try again.");
        return;
      }
      await load();
    } catch (e) {
      setPayError((e as Error).message || "Couldn't pay this invoice. Try again.");
    } finally {
      if (payingRef.current === invoice.id) {
        payingRef.current = null;
        setPayingId(null);
      }
    }
  }

  const [starting, setStarting] = useState(false);
  const startRef = useRef(false);
  async function startTeam() {
    if (starting || startRef.current) return;
    startRef.current = true;
    setStarting(true);
    setPayError("");
    try {
      const reply = await api<{ started: boolean; url?: string }>("/billing/team", { method: "POST" });
      if (reply.url) {
        if (isPaystackCheckoutUrl(reply.url) && leaveTo(reply.url)) return;
        setPayError("Couldn't open Paystack checkout. Try again.");
        return;
      }
      await load();
    } catch (e) {
      setPayError((e as Error).message || "Couldn't start Team. Try again.");
    } finally {
      startRef.current = false;
      setStarting(false);
    }
  }

  return (
    <main className="product-page billing-page" id="main-content" tabIndex={-1}>
      <BillingBody
        overview={overview}
        loading={loading}
        error={error}
        payError={payError}
        onDismissPayError={() => setPayError("")}
        payingId={payingId}
        onRetry={() => void load()}
        onPay={(invoice) => void pay(invoice)}
        onStartTeam={() => void startTeam()}
        startingTeam={starting}
        coupon={<CouponForm onRedeemed={() => void load()} />}
      />
    </main>
  );
}