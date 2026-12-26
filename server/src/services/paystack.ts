// The client for Paystack (https://docs.paystack.co), Envi's payment provider.
// Envi keeps its own invoice ledger; Paystack is only the rail: a saved-card
// charge via a stored authorization, or a hosted initialize checkout as the
// pay-any-method fallback. There is no Paystack customer pre-creation step.

import { equalHex, hmacSha512Hex, sha256Hex } from "../crypto";
import type { PaystackInvoiceClient } from "./invoices";

export const BASE_URL = "https://api.paystack.co";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export type Checkout = { checkout_id: string; checkout_url: string };
export type Charge = { id: string; status: string; paused?: boolean; authorization_url?: string };
// InitializeInput is a priced hosted checkout: one invoice amount, settled by
// whichever Paystack channels the account offers (none are named).
export type InitializeInput = {
  email: string;
  amountMinor: number;
  currency: string;
  reference: string;
  metadata: Record<string, string>;
  callbackUrl?: string;
};
// EventData is the part of a webhook event's data Envi reads. Every field is optional: events differ.
export type EventData = {
  customer_id?: string;
  customer?: string | { id?: string; customer_id?: string; email?: string } | null;
  email?: string;
  metadata?: Record<string, string | undefined>;
  mode?: string;
  card_brand?: string;
  card_last4?: string;
  product_id?: string;
  status?: string;
  subscription_id?: string;
  current_period_end?: string;
  cancel_at_period_end?: boolean;
  charge_id?: string;
  reference?: string;
  reason?: string;
  payment_status?: string;
  invoice_id?: string;
  currency?: string;
  total?: string;
  amount_paid?: string;
  amount_remaining?: string;
  period_start?: string;
  period_end?: string;
  authorization?: { authorization_code?: string; brand?: string; last4?: string; reusable?: boolean; signature?: string };
};
export type PaymentEvent = { id: string; type: string; created_at?: string; data: EventData };

type Reply = {
  status?: boolean;
  message?: string;
  data?: Record<string, unknown> & {
    id?: string | number;
    status?: string;
    authorization_url?: string;
    access_code?: string;
    reference?: string;
  };
};

// Paystack is the part of the provider billing uses; tests replace it with a fake.
export interface Paystack {
  live: boolean;
  chargeAuthorization(email: string, authorizationCode: string, minor: number, currency: string, reference: string): Promise<Charge>;
  initializeTransaction(input: InitializeInput): Promise<Checkout>;
}

// PaystackError is a non-2xx reply from Paystack. Its body is logged, never shown to users.
export class PaystackError extends Error {
  constructor(public status: number, public body: string) {
    super(`paystack: ${status}: ${body}`);
  }
}

// paystackClient builds the client from a secret key (sk_live_ or sk_test_).
export function paystackClient(rawKey: string): Paystack {
  const key = rawKey.trim();
  let live: boolean;
  if (key.startsWith("sk_live_")) live = true;
  else if (key.startsWith("sk_test_")) live = false;
  else if (key === "") throw new Error("no Paystack key");
  else throw new Error("unrecognised Paystack key: expected sk_live_ or sk_test_");

  async function call<T = Reply>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(BASE_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    const text = (await response.text()).slice(0, 1 << 20);
    if (response.status >= 300) throw new PaystackError(response.status, text.trim());
    return (text ? JSON.parse(text) : {}) as T;
  }

  return {
    live,
    async chargeAuthorization(email, authorizationCode, minor, currency, reference) {
      // The reference is the idempotency anchor: a retry charges the same
      // invoice only once. queue:true is Paystack's ask for scheduled charges.
      const reply = await call("POST", "/transaction/charge_authorization", {
        email,
        amount: minor,
        currency,
        authorization_code: authorizationCode,
        reference,
        queue: true,
      }) as Reply;
      const data = reply.data ?? {};
      return {
        id: String(data.id ?? ""),
        status: String(data.status ?? ""),
        paused: Boolean(data.paused),
        authorization_url: typeof data.authorization_url === "string" ? data.authorization_url : undefined,
      };
    },
    async initializeTransaction(input) {
      const reply = await call("POST", "/transaction/initialize", {
        email: input.email,
        amount: input.amountMinor,
        currency: input.currency,
        reference: input.reference,
        ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
        metadata: input.metadata,
      }) as Reply;
      const url = reply.data?.authorization_url;
      if (!url) throw new Error("paystack: checkout created with no url in the reply");
      return { checkout_id: String(reply.data?.access_code ?? input.reference), checkout_url: url };
    },
  };
}

// paystackInvoiceClient adapts a Paystack client to the invoice rails in
// ./invoices: a saved-authorization charge first, a hosted checkout as fallback.
export function paystackInvoiceClient(paystack: Paystack, returnUrls?: { success: string; cancel: string }): PaystackInvoiceClient {
  return {
    async tryCharge(email, authorizationCode, amountMinor, currency, reference) {
      const charge = await paystack.chargeAuthorization(email, authorizationCode, amountMinor, currency, reference);
      // A 2FA-paused charge is in flight, not settled and not declined.
      return { id: charge.id, status: charge.paused ? "processing" : charge.status };
    },
    async createHostedCheckout(input) {
      const checkout = await paystack.initializeTransaction({
        email: input.email,
        amountMinor: input.amountMinor,
        currency: input.currency,
        reference: input.reference,
        metadata: input.metadata,
        callbackUrl: returnUrls?.success,
      });
      return { checkout_url: checkout.checkout_url, checkout_id: checkout.checkout_id, hosted_url: checkout.checkout_url };
    },
  };
}

// money writes minor units as the decimal string a provider would want: 1234 -> "12.34".
// (Paystack amounts are integer minor units; fakes and call strings still use this.)
export function money(minor: number): string {
  const sign = minor < 0 ? "-" : "";
  const magnitude = Math.abs(minor);
  return `${sign}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, "0")}`;
}

// verifyPaystackWebhook checks a delivery and decodes it. The current scheme
// sends Paystack-Signature: t=<unix>,v1=<keyId>:<hex> (HMAC-SHA512 over
// t + "." + raw body, keyed with the whsec_ webhook secret including its
// prefix, 300s tolerance). The legacy X-Paystack-Signature header (HMAC-SHA512
// over the raw body keyed with the sk_ secret) is still sent while a secret
// key exists, so it is accepted as a fallback during the switch.
export async function verifyPaystackWebhook(
  webhookSecret: string,
  secretKey: string,
  headers: Headers,
  body: string,
  now: Date,
): Promise<PaymentEvent> {
  const badSignature = new Error("paystack: webhook signature does not verify");
  let verified = false;
  const signatureHeader = headers.get("Paystack-Signature") ?? "";
  if (signatureHeader) {
    if (!webhookSecret) throw new Error("paystack: no webhook secret configured");
    const parts = Object.fromEntries(signatureHeader.split(",").map((part) => {
      const equalsAt = part.indexOf("=");
      return equalsAt < 0 ? [part.trim(), ""] : [part.slice(0, equalsAt).trim(), part.slice(equalsAt + 1)];
    }));
    const timestamp = parts.t ?? "";
    const v1 = parts.v1 ?? "";
    const hex = v1.includes(":") ? v1.slice(v1.indexOf(":") + 1) : v1;
    if (!timestamp || !hex || !/^-?\d+$/.test(timestamp)) throw badSignature;
    const ageSeconds = now.getTime() / 1000 - Number(timestamp);
    if (Math.abs(ageSeconds) > SIGNATURE_TOLERANCE_SECONDS) throw badSignature;
    const expected = await hmacSha512Hex(webhookSecret, `${timestamp}.${body}`);
    verified = equalHex(hex.trim().toLowerCase(), expected);
  } else {
    const legacy = headers.get("X-Paystack-Signature") ?? "";
    if (!legacy || !secretKey) throw badSignature;
    const expected = await hmacSha512Hex(secretKey, body);
    verified = equalHex(legacy.trim().toLowerCase(), expected);
  }
  if (!verified) throw badSignature;

  const payload = JSON.parse(body) as { event?: string; data?: EventData };
  if (!payload.event || !payload.data) throw new Error("paystack: webhook has no event or data");
  const data = payload.data;
  const dedupe = typeof data.reference === "string" && data.reference
    ? data.reference
    : String(data.charge_id ?? data.invoice_id ?? (await sha256Hex(body)).slice(0, 24));
  return {
    id: `${payload.event}:${dedupe}`,
    type: payload.event,
    created_at: typeof data.period_start === "string" ? data.period_start : undefined,
    data,
  };
}

// signPaystackWebhook produces a current-scheme signature header, for tests.
export async function signPaystackWebhook(secret: string, body: string, at: Date): Promise<string> {
  const timestamp = String(Math.floor(at.getTime() / 1000));
  const hex = await hmacSha512Hex(secret, `${timestamp}.${body}`);
  return `t=${timestamp},v1=test:${hex}`;
}
