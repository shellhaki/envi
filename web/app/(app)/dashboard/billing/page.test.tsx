import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BillingBody, isPaystackCheckoutUrl, type Account, type Invoice, type Overview } from "./billing-body";

const noop = () => {};

function account(overrides: Partial<Account> = {}): Account {
  return {
    org_id: "org_1",
    plan: "free",
    currency: "NGN",
    card_saved: false,
    card_brand: "",
    card_last4: "",
    subscription_status: "",
    cancel_at_period_end: false,
    current_period_end: null,
    trial_ends_at: null,
    trial_used: false,
    payg_cap: 20,
    ...overrides,
  };
}

function invoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: "inv_1",
    number: "INV-2027-01-001",
    currency: "NGN",
    amount_minor: 10000,
    status: "open",
    hosted_url: null,
    period_start: "2026-12-15T00:00:00.000Z",
    period_end: "2027-01-15T00:00:00.000Z",
    due_at: "2027-01-15T00:00:00.000Z",
    paid_at: null,
    created_at: "2027-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function overview(overrides: Partial<Overview> = {}): Overview {
  return {
    enabled: true,
    account: account(),
    prices: { team: 10000 },
    next_invoice: null,
    invoices: [],
    ...overrides,
  };
}

function markup(body: React.ReactNode) {
  return renderToStaticMarkup(<>{body}</>);
}

describe("billing body", () => {
  test("new USD workspaces can start Team without a card and see the renewal price", () => {
    const render = (changes: Partial<Account>) => markup(
      <BillingBody overview={overview({ account: account({ currency: "USD", ...changes }), prices: { team: 400 } })}
        loading={false} error="" onRetry={noop} onStartTeam={noop} />,
    );
    const fresh = render({});
    expect(fresh).toContain("Start free month");
    expect(fresh).toContain("No card needed today");
    expect(fresh).toContain("$4.00");
    expect(render({ trial_used: true })).not.toContain("Start free month");
    const active = render({ plan: "team", subscription_status: "trialing", trial_used: true, trial_ends_at: "2027-02-28T12:00:00Z" });
    expect(active).toContain("Your free month ends on");
    expect(active).toContain("Pay the");
    expect(active).not.toContain("Start free month");
  });

  test("a coupon shows when Team ends and never asks for money", () => {
    const render = (cancel: boolean) => markup(
      <BillingBody overview={overview({ account: account({ currency: "USD", plan: "team", subscription_status: "active", cancel_at_period_end: cancel, current_period_end: "2027-04-15T12:00:00Z" }), prices: { team: 400 } })}
        onRetry={noop} coupon={<p>coupon form</p>} />,
    );
    const free = render(true);
    expect(free).toContain("Until April 15, 2027");
    expect(free).toContain("Nothing is charged");
    expect(free).toContain("coupon form");
    expect(free).not.toContain("Next billing date");
    expect(free).not.toContain("$4.00");
    expect(render(false)).toContain("Next billing date");
  });

  test("free plan with no invoices shows the empty state and no-card line", () => {
    const html = markup(
      <BillingBody overview={overview()} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("Billing");
    expect(html).toContain("Free");
    expect(html).toContain("₦100.00");
    expect(html).toContain("per month");
    expect(html).toContain("No invoices yet");
    expect(html).toContain("Your first invoice will appear here after your first month.");
    expect(html).toContain("No card saved");
    expect(html).not.toContain(">Pay<");
  });

  test("an open next invoice shows its amount, due date and a Pay button", () => {
    const open = invoice();
    const html = markup(
      <BillingBody
        overview={overview({
          account: account({ plan: "team", subscription_status: "active", current_period_end: "2027-01-15T00:00:00.000Z" }),
          next_invoice: open,
          invoices: [open],
        })}
        loading={false}
        error=""
        onRetry={noop}
        onPay={noop}
      />,
    );
    expect(html).toContain("Next invoice");
    expect(html).toContain("₦100.00");
    expect(html).toContain("INV-2027-01-001");
    expect(html).toContain("January");
    expect(html).toContain("2027");
    expect(html).toContain(">Pay</button>");
  });

  test("a paid invoice appears in history without a Pay action", () => {
    const paid = invoice({ id: "inv_2", number: "INV-2026-12-001", status: "paid", paid_at: "2026-12-15T00:00:00.000Z" });
    const html = markup(
      <BillingBody
        overview={overview({
          account: account({ plan: "team", subscription_status: "active", current_period_end: "2027-01-15T00:00:00.000Z" }),
          invoices: [paid],
        })}
        loading={false}
        error=""
        onRetry={noop}
        onPay={noop}
      />,
    );
    expect(html).toContain("Invoice history");
    expect(html).toContain("INV-2026-12-001");
    expect(html).toContain("₦100.00");
    expect(html).toContain(">Paid</span>");
    expect(html).not.toContain(">Pay</button>");
    expect(html).not.toContain(">Pay<");
  });

  test("a paid ₦0 invoice is explained as the free first month", () => {
    const free = invoice({ id: "inv_3", number: "INV-2026-11-001", amount_minor: 0, status: "paid", paid_at: "2026-11-15T00:00:00.000Z" });
    const html = markup(
      <BillingBody
        overview={overview({
          account: account({ plan: "team", subscription_status: "active", current_period_end: "2027-01-15T00:00:00.000Z", trial_used: true }),
          invoices: [free],
        })}
        loading={false}
        error=""
        onRetry={noop}
        onPay={noop}
      />,
    );
    expect(html).toContain("₦0.00");
    expect(html).toContain("Your first month was free");
  });

  test("a saved card is named by brand and last four, with no update button", () => {
    const html = markup(
      <BillingBody
        overview={overview({ account: account({ card_saved: true, card_brand: "visa", card_last4: "4242" }) })}
        loading={false}
        error=""
        onRetry={noop}
        onPay={noop}
      />,
    );
    expect(html).toContain("Visa");
    expect(html).toContain("4242");
    expect(html.toLowerCase()).not.toContain("update card");
  });

  test("a load error offers Retry and loading stays inside each panel", () => {
    const failed = markup(<BillingBody overview={null} loading={false} error="Billing failed to load." onRetry={noop} />);
    expect(failed).toContain("Retry");
    expect(failed).toContain("Billing failed to load.");
    const loading = markup(<BillingBody overview={null} loading={true} error="" onRetry={noop} />);
    expect(loading).not.toContain("skeleton");
    expect(loading).toContain("Loading invoices");
    expect(loading).toContain("Loading billing");
    expect(loading).toContain("Invoice history");
  });

  test("billing disabled shows the billing-off branch", () => {
    const html = markup(
      <BillingBody overview={overview({ enabled: false })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("Billing is off");
    expect(html).toContain("Everything on this instance is free.");
  });

  test("a pay error is shown as an alert", () => {
    const html = markup(
      <BillingBody overview={overview()} loading={false} error="" payError="Card declined." onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("Card declined.");
    expect(html).toContain('role="alert"');
  });

  test("a failed invoice shows a Pay action labelled with its number", () => {
    const failed = invoice({ id: "inv_failed", number: "INV-2027-02-001", status: "failed" });
    const html = markup(
      <BillingBody overview={overview({ invoices: [failed] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain(">Failed</span>");
    expect(html).toContain('aria-label="Pay invoice INV-2027-02-001"');
    expect(html).toContain(">Pay</button>");
  });

  test("a void invoice with a Paystack URL shows only View invoice", () => {
    const voided = invoice({ id: "inv_void", number: "INV-2027-03-001", status: "void", hosted_url: "https://checkout.paystack.com/inv_void" });
    const html = markup(
      <BillingBody overview={overview({ invoices: [voided] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain(">Void</span>");
    expect(html).toContain('aria-label="View invoice INV-2027-03-001"');
    expect(html).toContain("(opens in a new tab)");
    expect(html).not.toContain(">Pay</button>");
  });

  test("a Paystack hosted URL renders a labelled Pay link on a payable invoice", () => {
    const open = invoice({ hosted_url: "https://checkout.paystack.com/session_1" });
    const html = markup(
      <BillingBody overview={overview({ invoices: [open] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain('href="https://checkout.paystack.com/session_1"');
    expect(html).toContain('aria-label="Pay invoice INV-2027-01-001"');
    expect(html).toContain("(opens in a new tab)");
  });

  test("a non-Paystack hosted URL is never linked", () => {
    const poisoned = invoice({ id: "inv_bad", status: "paid", hosted_url: "https://example.com/phish" });
    const html = markup(
      <BillingBody overview={overview({ invoices: [poisoned] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).not.toContain("example.com/phish");
    expect(html).not.toContain("View invoice");
  });

  test("paying one invoice disables every Pay button and marks that invoice working", () => {
    const open = invoice();
    const other = invoice({ id: "inv_2", number: "INV-2027-02-001", status: "open" });
    const html = markup(
      <BillingBody overview={overview({ invoices: [open, other] })} loading={false} error="" payingId="inv_1" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("Working…");
    expect(html.split('disabled=""').length - 1).toBe(2);
  });

  test("Retry is disabled while loading", () => {
    const html = markup(
      <BillingBody overview={overview()} loading={true} error="Billing failed to load." onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("Retry");
    expect(html).toContain('disabled=""');
  });

  test("the displayed next invoice is not repeated in history", () => {
    const open = invoice();
    const html = markup(
      <BillingBody overview={overview({ next_invoice: open, invoices: [open] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html.split(">Pay</button>").length - 1).toBe(1);
    expect(html).toContain("No invoices yet");
  });

  test("UTC-midnight dates render on the UTC calendar day", () => {
    const open = invoice();
    const html = markup(
      <BillingBody overview={overview({ next_invoice: open, invoices: [] })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(html).toContain("January 15, 2027");
  });

  test("the team price is labelled as such unless the current plan is team", () => {
    const free = markup(
      <BillingBody overview={overview()} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(free).toContain("Team costs");
    const team = markup(
      <BillingBody overview={overview({ account: account({ plan: "team" }) })} loading={false} error="" onRetry={noop} onPay={noop} />,
    );
    expect(team).toContain("<small>/month</small>");
    expect(team).not.toContain("Team costs");
  });
});

describe("paystack checkout guard", () => {
  test("only https checkout.paystack.com addresses pass", () => {
    expect(isPaystackCheckoutUrl("https://checkout.paystack.com/session_1")).toBe(true);
    expect(isPaystackCheckoutUrl("https://paystack.com/checkout/session_1")).toBe(false);
    expect(isPaystackCheckoutUrl("https://example.com/checkout")).toBe(false);
    expect(isPaystackCheckoutUrl("http://checkout.paystack.com/checkout")).toBe(false);
    expect(isPaystackCheckoutUrl("javascript:alert(1)")).toBe(false);
    expect(isPaystackCheckoutUrl("not a url")).toBe(false);
  });
});