import { RefreshButton } from "../RefreshButton";
// The plan for your own organization. Payment pages open in the browser; the rest happens here.
import { CreditCard, ExternalLink } from "../icons";
import { useCallback, useEffect, useState } from "react";
import { useChanged } from "../shared";
import { useApp } from "../app";
import { call, envi } from "../lib/envi";
import { money, shortDate } from "../lib/format";
import { Empty, Loading, PageHead, Segmented, Sheet, SheetButtons } from "../ui";

type Account = {
  plan: "free" | "payg" | "team"; currency: "USD" | "NGN"; card_saved: boolean; card_brand: string; card_last4: string;
  subscription_status: string; cancel_at_period_end: boolean; current_period_end: string | null; payg_cap: number;
};
type Charge = { month: string; currency: string; members: number; amount_minor: number; carried_minor: number; status: string; attempts: number; last_error: string };
type Overview = {
  enabled: boolean; account: Account; people: { email: string }[]; counted_this_month: number; projected_minor: number; past_due: boolean;
  charges: Charge[]; team_available: boolean; prices: { per_member: Record<string, number>; minimum: Record<string, number>; team: number };
};

const PLAN_NAME = { free: "Free", payg: "Pay as you go", team: "Team" } as const;
const STATUS: Record<string, string> = { carried: "Rolled into next month", processing: "Processing", succeeded: "Paid", failed: "Failed", settled: "Paid with a later month" };

export function BillingPage() {
  const app = useApp();
  const [data, setData] = useState<Overview | null>(null);
  const [busy, setBusy] = useState("");
  const [currency, setCurrency] = useState<"USD" | "NGN">("USD");
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(() => {
    return call<Overview>("GET", "/billing").then((d) => { setData(d); if (d.account.plan === "payg") setCurrency(d.account.currency); }).catch((e) => app.fail(e));
  }, [app.fail]);
  useEffect(() => { void load(); }, [load]);
  useChanged(load);

  // Checkout and the card portal are payment pages, so they open in the browser.
  async function act(name: string, path: string, body?: unknown) {
    setBusy(name);
    try {
      const r = await call<{ url?: string } | null>("POST", path, body);
      if (r?.url) { await envi.openUrl(r.url); app.notify("Finish in your browser, then come back and refresh."); }
      else { app.notify("Done."); load(); }
    } catch (e) { app.fail(e); }
    setBusy("");
  }

  if (!data) return <div className="page"><PageHead title="Billing" /><div className="content"><Loading /></div></div>;
  if (!data.enabled) return <div className="page"><PageHead title="Billing" /><div className="content"><Empty icon={<CreditCard />} title="Billing is off on this server" text="Everything is free here." /></div></div>;
  const a = data.account;
  const teamOn = a.plan === "team" && ["active", "trialing", "past_due"].includes(a.subscription_status);

  return (
    <div className="page">
      <PageHead title="Billing" sub="For your own organization: the projects you created." actions={<RefreshButton load={load} />} />
      <div className="content">
        {data.past_due && <div className="alert">A payment failed. <button className="button small primary" onClick={() => act("retry", "/billing/retry")} disabled={!!busy}>Retry now</button></div>}

        <section className="panel current-plan">
          <div>
            <span className="kicker">Current plan</span>
            <h2>{PLAN_NAME[a.plan]}</h2>
            <p className="muted">
              {a.plan === "free" && "Just you. Choose a plan to share with anyone else."}
              {a.plan === "payg" && `${money(data.prices.per_member[a.currency], a.currency)} per extra person per month, charged in ${a.currency}.`}
              {a.plan === "team" && (teamOn ? (a.cancel_at_period_end ? `Ends ${shortDate(a.current_period_end)}.` : `Renews ${shortDate(a.current_period_end)}.`) : `Subscription ${a.subscription_status || "pending"}.`)}
            </p>
          </div>
          <div className="row">
            {a.card_saved && <span className="muted">{a.card_brand} ending {a.card_last4}</span>}
            {(a.card_saved || a.plan !== "free") && <button className="button secondary" onClick={() => act("portal", "/billing/portal")} disabled={!!busy}><ExternalLink />Manage card</button>}
            {(a.plan === "payg" || (teamOn && !a.cancel_at_period_end)) && <button className="button danger-outline" onClick={() => setCancelling(true)} disabled={!!busy}>{a.plan === "team" ? "Cancel Team" : "Leave pay as you go"}</button>}
          </div>
        </section>

        <div className="plans">
          <Plan name="Free" price="$0" text="Just you, every feature." current={a.plan === "free"} />
          <Plan name="Pay as you go" price={`${money(data.prices.per_member[currency], currency)}`} unit="per extra person a month" text={`Pay only for the people you add, up to ${a.payg_cap}.`} current={a.plan === "payg" && a.currency === currency}
            extra={<Segmented label="Currency" value={currency} onChange={setCurrency} options={[{ value: "USD", label: "USD" }, { value: "NGN", label: "NGN" }]} />}
            action={<button className="button primary" onClick={() => act("payg", "/billing/payg", { currency })} disabled={!!busy}>{busy === "payg" && <span className="spinner" />}{a.plan === "payg" ? `Switch to ${currency}` : "Choose"}</button>} />
          {data.team_available && <Plan name="Team" price={money(data.prices.team, "USD")} unit="a month" text="A flat price for the whole team." current={teamOn}
            action={!teamOn ? <button className="button accent" onClick={() => act("team", "/billing/team")} disabled={!!busy}>{busy === "team" && <span className="spinner" />}Choose Team</button> : undefined} />}
        </div>

        <section className="panel">
          <div className="panel-head"><h2>This month</h2>{a.plan === "payg" && <span className="badge">so far {money(data.projected_minor, a.currency)}</span>}</div>
          <p className="muted">{data.counted_this_month} {data.counted_this_month === 1 ? "person" : "people"} counted{data.people.length ? `: ${data.people.map((p) => p.email).join(", ")}` : "."}</p>
        </section>

        {data.charges.length > 0 && <section className="panel">
          <div className="panel-head"><h2>Charges</h2></div>
          <div className="table charges">
            <div className="thead"><span>Month</span><span>People</span><span>Amount</span><span>Status</span></div>
            {data.charges.map((c) => (
              <div className="trow" key={c.month + c.currency}>
                <span>{c.month}</span><span>{c.members}</span><span>{money(c.amount_minor, c.currency)}</span>
                <span className={"status " + c.status} title={c.last_error || undefined}>{STATUS[c.status] ?? c.status}</span>
              </div>
            ))}
          </div>
        </section>}
      </div>
      {cancelling && <Sheet title={a.plan === "team" ? "Cancel Team?" : "Leave pay as you go?"} sub="People you shared with keep access until the end of the period, then only you can use your projects." onClose={() => setCancelling(false)} busy={busy === "cancel"}
        onSubmit={async (done) => { await act("cancel", "/billing/cancel"); done(); }}
        footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy === "cancel"} label="Cancel plan" danger />}>
        <p className="muted">You can choose a plan again at any time.</p>
      </Sheet>}
    </div>
  );
}

function Plan({ name, price, unit, text, current, extra, action }: { name: string; price: string; unit?: string; text: string; current: boolean; extra?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={"plan" + (current ? " current" : "")}>
      <div className="plan-top"><strong>{name}</strong>{current && <span className="badge selected">Current</span>}</div>
      <div className="plan-price">{price}{unit && <small> {unit}</small>}</div>
      <p className="muted">{text}</p>
      {extra}
      {!current && action}
    </div>
  );
}
