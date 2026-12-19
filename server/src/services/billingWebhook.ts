// Applying Paystack webhooks. Each event is applied once: its id is recorded
// in paystack_events in the same transaction that applies it, so a delivery
// that fails rolls the marker back and Paystack retries it. Only
// charge.success does work: it settles the invoice its reference names and,
// when the charge created a reusable authorization, stores that authorization
// for future months. Declines are read from the synchronous charge reply
// (Paystack sends no reliable charge.failed event), and subscription/invoice
// events belong to Paystack products Envi does not use, so every other event
// is recorded and acknowledged as a no-op.

import type { Deps } from "../deps";
import type { EventData, PaymentEvent } from "./paystack";
import { captureAuthorization, invoiceIdFromReference, markInvoicePaidByReference } from "./invoices";

function customerEmail(data: EventData): string {
  const customer = data.customer;
  if (customer && typeof customer === "object") return customer.email ?? "";
  return data.email ?? "";
}

export async function applyEvent(deps: Deps, event: PaymentEvent): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const seen = await tx.one(`SELECT id FROM paystack_events WHERE id = $1`, [event.id]);
    if (seen) return; // already applied
    const data = event.data ?? {};
    const reference = typeof data.reference === "string" ? data.reference : "";

    if (event.type === "charge.success") {
      const invoiceId = invoiceIdFromReference(reference);
      if (invoiceId) {
        // A saved-authorization charge or a hosted checkout settled this
        // invoice. Both helpers are idempotent and resolve the organization
        // from the invoice itself.
        await markInvoicePaidByReference(tx, reference, deps.now());
        const auth = data.authorization;
        await captureAuthorization(tx, invoiceId, {
          email: customerEmail(data),
          authorizationCode: auth?.authorization_code,
          brand: auth?.brand,
          last4: auth?.last4,
          reusable: auth?.reusable,
        });
      }
    }

    // Recorded after a successful apply, in the same transaction.
    await tx.exec(`INSERT INTO paystack_events (id, type) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [event.id, event.type]);
  });
}
