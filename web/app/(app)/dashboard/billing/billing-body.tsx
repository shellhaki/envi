import { CircleAlert, CreditCard, ExternalLink } from "@/components/icons";
import { money } from "@/lib/money";

/*
  Invoice billing: the dashboard reads GET /billing and pays an open invoice
  through POST /billing/invoices/:id/pay. The server tries a saved card
  first; when there is no usable card it hands back a Paystack checkout URL,
  and only a Paystack https URL is ever followed.
*/

export type InvoiceStatus = "open" | "paid" | "failed" | "void";

export type Invoice = {
  id: string;
  number: string;
  currency: string;
  amount_minor: number;
  status: InvoiceStatus;
  hosted_url: string | null;
  period_start: string;
  period_end: string;
  due_at: string | null;
  paid_at: string | null;
  created_at: string;
};

export type Account = {
  org_id: string;
  plan: string;
  currency: string;
  card_saved: boolean;
  card_brand: string;
  card_last4: string;
  subscription_status: string;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
  trial_ends_at: string | null;
  trial_used: boolean;
  payg_cap: number;
};

export type Overview = {
  enabled: boolean;
  account: Account;
  prices: { team: number };
  next_invoice: Invoice | null;
  invoices: Invoice[];
};

// Only a Paystack https address may be left for: a checkout URL is handed back
// by our own API, but following any https address it named would let a bad
// reply send the browser anywhere.
import { isPaystackCheckoutUrl } from "@/lib/redirect";
export { isPaystackCheckoutUrl };

function formatDate(value: string | null | undefined, short = false): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, short ? { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" } : { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function planLabel(plan: string): string {
  if (plan === "team") return "Team";
  if (plan === "payg") return "Pay as you go";
  return "Free";
}

function statusLabel(status: string): string {
  if (!status) return "—";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function statusClass(status: InvoiceStatus): string {
  if (status === "paid") return "success";
  if (status === "open") return "pending";
  if (status === "failed") return "prod";
  return "dev";
}

function payable(invoice: Invoice): boolean {
  return invoice.status === "open" || invoice.status === "failed";
}

function PageHeader() {
  return (
    <div className="page-title">
      <div>
        <span className="eyebrow">Workspace</span>
        <h1>Billing</h1>
        <p>Your plan, payment method and invoices.</p>
      </div>
    </div>
  );
}

// BillingBody renders every billing state from plain props so the states are
// testable without fetching, following the old PaymentCardBody pattern. The
// page below fetches the real overview and hands it over with the pay and
// retry handlers.
export function BillingBody({
  overview,
  loading = false,
  error = "",
  payError = "",
  payingId = null,
  onRetry,
  onPay,
  onStartTeam,
  startingTeam = false,
}: {
  overview?: Overview | null;
  loading?: boolean;
  error?: string;
  payError?: string;
  payingId?: string | null;
  onRetry?: () => void;
  onPay?: (invoice: Invoice) => void;
  onStartTeam?: () => void;
  startingTeam?: boolean;
}) {
  if (!overview && loading) {
    return (
      <>
        <PageHeader />
        <section className="panel billing-skeleton-panel" aria-busy="true">
          <span className="sr-only">Loading billing</span>
          <span className="skeleton billing-skeleton-label" />
          <span className="skeleton billing-skeleton-title" />
          <span className="skeleton billing-skeleton-line" />
          <span className="skeleton billing-skeleton-button" />
        </section>
        <section className="panel billing-skeleton-panel" aria-busy="true">
          <span className="skeleton billing-skeleton-label" />
          <span className="skeleton billing-skeleton-line" />
        </section>
        <section className="panel" aria-busy="true">
          <div className="panel-head"><h2>Invoice history</h2></div>
          <div className="skeleton-list">
            {[0, 1, 2].map((i) => (
              <div className="skeleton-row" key={i}><span className="skeleton" /><span className="skeleton" /></div>
            ))}
          </div>
        </section>
      </>
    );
  }

  if (!overview) {
    return (
      <>
        <PageHeader />
        <section className="panel">
          <div className="billing-load-error">
            <p className="form-error" role="alert">{error || "Couldn't load billing."}</p>
            <button type="button" className="button secondary" disabled={loading} onClick={onRetry}>Retry</button>
          </div>
        </section>
      </>
    );
  }

  const { account, prices, nextInvoiceRow, invoices } = {
    account: overview.account,
    prices: overview.prices,
    nextInvoiceRow: overview.next_invoice,
    invoices: overview.invoices ?? [],
  };
  const nextInvoice = nextInvoiceRow && payable(nextInvoiceRow) ? nextInvoiceRow : null;
  const historyInvoices = invoices.filter((invoice) => invoice.id !== nextInvoice?.id);
  const nextBilling = account.current_period_end || account.trial_ends_at;
  const price = money(prices?.team, account.currency);
  const freeInvoice = [...invoices, ...(nextInvoiceRow ? [nextInvoiceRow] : [])].find(
    (invoice) => invoice.amount_minor === 0 && invoice.status === "paid",
  );
  const canTrial = account.currency === "USD" && !account.trial_used && !invoices.some(i => i.status !== "void");
  const inTrial = account.subscription_status === "trialing" && !nextInvoice;
  const cardText = account.card_brand
    ? account.card_brand.charAt(0).toUpperCase() + account.card_brand.slice(1) + (account.card_last4 ? " •••• " + account.card_last4 : "")
    : account.card_last4
      ? "•••• " + account.card_last4
      : "Card saved";
  const nextBillingLine = nextBilling
    ? "Next billing date is " + formatDate(nextBilling) + "."
    : "Your first invoice will appear here after your first month.";

  if (overview.enabled === false) {
    return (
      <>
        <PageHeader />
        <section className="panel">
          <div className="panel-head"><h2>Billing is off</h2></div>
          <div className="billing-off">
            <CreditCard aria-hidden="true" />
            <div>
              <strong>Everything on this instance is free.</strong>
              <p>Billing is not turned on here, so there is nothing to pay.</p>
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader />

      {account.plan === "free" && !account.card_saved && !nextInvoice && onStartTeam ? (
        <section className="panel billing-start-team">
          <div className="billing-copy">
            <span className="billing-label">Start Team</span>
            <strong>
              {canTrial ? "Your first month is free." : "Start Team for " + price + " per month."}
            </strong>
            <span className="admin-dim">
              {canTrial
                ? "No card needed today. After one month, pay your first " + price + " invoice to continue. Team renews monthly."
                : "Pay the first invoice at checkout. A reusable card will be charged monthly."}
            </span>
          </div>
          <div className="billing-actions">
            <button type="button" className="button primary large" disabled={startingTeam} onClick={onStartTeam}>
              {startingTeam ? "Starting…" : canTrial ? "Start free month" : "Continue to checkout"}
            </button>
          </div>
        </section>
      ) : null}

      {payError ? (
        <div className="billing-alert" role="alert">
          <CircleAlert aria-hidden="true" />
          <span>{payError}</span>
        </div>
      ) : null}
      {error ? (
        <section className="panel">
          <div className="billing-load-error">
            <p className="form-error" role="alert">{error}</p>
            <button type="button" className="button secondary" disabled={loading} onClick={onRetry}>Retry</button>
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Current plan</h2>
          {freeInvoice ? <span className="badge selected">Free first month</span> : null}
        </div>
        <div className="billing-current">
          <div className="billing-current-main">
            <span className="billing-label">Plan</span>
            <strong>{planLabel(account.plan)}</strong>
            <p className="billing-current-sub">
              Status: {nextInvoice && account.subscription_status === "trialing" ? "Payment due" : statusLabel(account.subscription_status)}
            </p>
          </div>
          <div className="billing-current-side">
            <span className="billing-price">
              {price ?? "—"}
              <small>{account.plan === "team" ? "/month" : "Team price/month"}</small>
            </span>
            <span className="billing-next-billing">
              Next billing date: {nextBilling ? formatDate(nextBilling) : "—"}
            </span>
          </div>
        </div>
        {inTrial ? (
          <p className="billing-free-note">Your free month ends on {formatDate(account.trial_ends_at)}. Pay the {price} invoice here to continue with Team.</p>
        ) : freeInvoice ? (
          <p className="billing-free-note">Your first month was free — that invoice was {money(freeInvoice.amount_minor, freeInvoice.currency) ?? "₦0.00"}.</p>
        ) : null}
      </section>

      {nextInvoice ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Next invoice</h2>
            <span className={"badge " + statusClass(nextInvoice.status)}>{statusLabel(nextInvoice.status)}</span>
          </div>
          <div className="billing-next-invoice">
            <div>
              <span className="billing-label">Amount due</span>
              <span className="billing-due-amount">{money(nextInvoice.amount_minor, nextInvoice.currency) ?? "—"}</span>
              <p className="billing-muted">
                Due {formatDate(nextInvoice.due_at || nextInvoice.period_end)} · {nextInvoice.number}
              </p>
            </div>
            <button
              type="button"
              className="button accent"
              disabled={payingId !== null}
              aria-label={`Pay invoice ${nextInvoice.number}`}
              onClick={() => onPay?.(nextInvoice)}
            >
              {payingId === nextInvoice.id ? "Working…" : "Pay"}
            </button>
          </div>
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head"><h2>Payment method</h2></div>
        <div className="billing-payment-method">
          {account.card_saved ? (
            <span className="billing-card">
              <CreditCard aria-hidden="true" />
              {cardText}
            </span>
          ) : (
            <p className="billing-muted">No card saved — you&apos;ll pay the invoice at checkout and can save the card there.</p>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><h2>Invoice history</h2></div>
        {historyInvoices.length === 0 ? (
          <div className="empty billing-empty">
            <strong>No invoices yet</strong>
            <p>{nextBillingLine}</p>
          </div>
        ) : (
          <div className="data-table billing-invoices">
            <div className="thead">
              <span>Number</span>
              <span>Period</span>
              <span>Amount</span>
              <span>Status</span>
              <span>Action</span>
            </div>
            {historyInvoices.map((invoice) => (
              <div className="trow" key={invoice.id}>
                <span className="billing-invoice-number">{invoice.number}</span>
                <span>{formatDate(invoice.period_start, true)} – {formatDate(invoice.period_end, true)}</span>
                <span className="billing-amount">{money(invoice.amount_minor, invoice.currency) ?? "—"}</span>
                <span><span className={"badge " + statusClass(invoice.status)}>{statusLabel(invoice.status)}</span></span>
                <span className="billing-row-actions">
                  {payable(invoice) ? (
                    <>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={payingId !== null}
                        aria-label={`Pay invoice ${invoice.number}`}
                        onClick={() => onPay?.(invoice)}
                      >
                        {payingId === invoice.id ? "Working…" : "Pay"}
                      </button>
                      {invoice.hosted_url && isPaystackCheckoutUrl(invoice.hosted_url) ? (
                        <a className="button ghost" href={invoice.hosted_url} target="_blank" rel="noreferrer" aria-label={`Open hosted checkout for invoice ${invoice.number}`}>
                          Pay
                          <span className="sr-only">(opens in a new tab)</span>
                          <ExternalLink aria-hidden="true" />
                        </a>
                      ) : null}
                    </>
                  ) : invoice.hosted_url && isPaystackCheckoutUrl(invoice.hosted_url) ? (
                    <a className="button ghost" href={invoice.hosted_url} target="_blank" rel="noreferrer" aria-label={`View invoice ${invoice.number}`}>
                      View invoice
                      <span className="sr-only">(opens in a new tab)</span>
                      <ExternalLink aria-hidden="true" />
                    </a>
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

