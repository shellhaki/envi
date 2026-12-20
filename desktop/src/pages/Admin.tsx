import { RefreshButton } from "../RefreshButton";
// The operator area: live numbers, money in and out, operators, and announcements to every user.
// Announcers see only announcements; the rest needs the manage role.
import { Gauge, Megaphone, Plus, Trash2, UserPlus } from "../icons";
import { useCallback, useEffect, useState } from "react";
import { useChanged } from "../shared";
import { useApp } from "../app";
import { call, errorText, Operator } from "../lib/envi";
import { money, shortDate } from "../lib/format";
import { Empty, Field, Loading, PageHead, Segmented, Select, Sheet, SheetButtons } from "../ui";

type Recent = { new_users: number; new_projects: number; secret_writes: number; secret_reads: number; active_orgs: number; active_people: number };
type Expense = { id: string; amount_minor: number; currency: string; category: string; description: string; spent_on: string; recurring: string };
type Stats = {
  mode: string;
  totals: Record<string, number>;
  last_7_days: Recent; last_30_days: Recent;
  revenue: { available: boolean; note?: string; mrr: number; paid_orgs: number; free_orgs: number; team_orgs: number; payg_orgs: number; failed_charges: number; collected: { currency: string; this_month_minor: number; all_time_minor: number }[] };
  spending: { totals: { currency: string; total_minor: number; monthly_minor: number; count: number }[]; recent: Expense[] };
  signups: { email: string; name: string; created_at: string; projects: number; secrets: number }[];
};
type Announcement = { id: string; subject: string; body: string; sent_by_email: string; recipients: number; failures: number; created_at: string };
type Tab = "numbers" | "money" | "operators" | "announce";

const nf = new Intl.NumberFormat("en");

export function AdminPage() {
  const app = useApp();
  const who = app.who;
  const [tab, setTab] = useState<Tab>(who?.manage ? "numbers" : "announce");
  if (!who) return <div className="page"><PageHead title="Admin" /><div className="content"><Empty icon={<Gauge />} title="For operators" text="This page is for the people who run Envi." /></div></div>;
  const tabs = [
    ...(who.manage ? [{ value: "numbers" as Tab, label: "Numbers" }, { value: "money" as Tab, label: "Money" }, { value: "operators" as Tab, label: "Operators" }] : []),
    ...(who.announce ? [{ value: "announce" as Tab, label: "Announce" }] : []),
  ];
  return (
    <div className="page">
      <PageHead title="Admin" sub={`Signed in as ${who.role}.`} actions={<Segmented label="Section" value={tab} onChange={setTab} options={tabs} />} />
      <div className="content">
        {tab === "numbers" && <Numbers />}
        {tab === "money" && <Money />}
        {tab === "operators" && <Operators />}
        {tab === "announce" && <Announce />}
      </div>
    </div>
  );
}

function useStats() {
  const app = useApp();
  const [stats, setStats] = useState<Stats | null>(null);
  const load = useCallback(() => { return call<Stats>("GET", "/admin/stats").then(setStats).catch(app.fail); }, [app.fail]);
  useEffect(() => { void load(); }, [load]);
  useChanged(load);
  return [stats, load] as const;
}

function Numbers() {
  const [s, load] = useStats();
  if (!s) return <Loading />;
  const t = s.totals;
  const tiles: [string, number][] = [["Users", t.users], ["Projects", t.projects], ["Environments", t.environments], ["Secrets", t.secrets], ["Grants", t.grants], ["Service tokens", t.service_tokens], ["API keys", t.api_keys], ["Pending invites", t.pending_invites]];
  const recent = (r: Recent) => [["New users", r.new_users], ["New projects", r.new_projects], ["Secret writes", r.secret_writes], ["Secret reads", r.secret_reads], ["Active people", r.active_people]] as [string, number][];
  return <>
    <div className="row end"><RefreshButton load={load} /></div>
    <div className="stats">{tiles.map(([l, v]) => <div className="stat" key={l}><span className="stat-label">{l}</span><strong>{nf.format(v ?? 0)}</strong></div>)}</div>
    <div className="overview-grid even">
      {([["Last 7 days", s.last_7_days], ["Last 30 days", s.last_30_days]] as const).map(([title, r]) => (
        <section className="panel" key={title}><div className="panel-head"><h2>{title}</h2></div>
          <div className="kv">{recent(r).map(([l, v]) => <div key={l}><span className="muted">{l}</span><strong>{nf.format(v)}</strong></div>)}</div>
        </section>
      ))}
    </div>
    <section className="panel">
      <div className="panel-head"><h2>Newest sign-ups</h2></div>
      <div className="table signups">
        <div className="thead"><span>Person</span><span>Joined</span><span>Projects</span><span>Secrets</span></div>
        {s.signups.map((u) => <div className="trow" key={u.email}><span>{u.email}</span><span className="muted">{shortDate(u.created_at)}</span><span>{u.projects}</span><span>{u.secrets}</span></div>)}
      </div>
    </section>
  </>;
}

function Money() {
  const app = useApp();
  const [s, load] = useStats();
  const [adding, setAdding] = useState(false);
  if (!s) return <Loading />;
  const r = s.revenue;
  return <>
    <div className="stats">
      <div className="stat"><span className="stat-label">Team MRR</span><strong>${nf.format(r.mrr)}</strong></div>
      <div className="stat"><span className="stat-label">Paying orgs</span><strong>{r.paid_orgs}</strong></div>
      <div className="stat"><span className="stat-label">Free orgs</span><strong>{r.free_orgs}</strong></div>
      <div className="stat"><span className="stat-label">Failed charges</span><strong>{r.failed_charges}</strong></div>
    </div>
    {r.note && <p className="muted">{r.note}</p>}
    <div className="overview-grid even">
      <section className="panel"><div className="panel-head"><h2>Collected</h2></div>
        <div className="kv">{r.collected.length ? r.collected.map((c) => <div key={c.currency}><span className="muted">{c.currency} this month</span><strong>{money(c.this_month_minor, c.currency)}</strong></div>) : <p className="muted">Nothing yet.</p>}</div>
      </section>
      <section className="panel"><div className="panel-head"><h2>Spending</h2></div>
        <div className="kv">{s.spending.totals.map((c) => <div key={c.currency}><span className="muted">{c.currency} a month</span><strong>{money(c.monthly_minor, c.currency)}</strong></div>)}</div>
      </section>
    </div>
    <section className="panel">
      <div className="panel-head"><h2>Expenses</h2><button className="button secondary small" onClick={() => setAdding(true)}><Plus />Add expense</button></div>
      {s.spending.recent.length === 0 ? <p className="muted">No expenses recorded.</p> : <div className="table expenses">
        <div className="thead"><span>Date</span><span>Category</span><span>Description</span><span>Amount</span><span /></div>
        {s.spending.recent.map((x) => (
          <div className="trow" key={x.id}>
            <span className="muted">{x.spent_on}</span><span>{x.category}</span><span className="muted">{x.description}</span>
            <span>{money(x.amount_minor, x.currency)}{x.recurring !== "once" && <small className="muted"> / {x.recurring === "monthly" ? "month" : "year"}</small>}</span>
            <div className="row-actions visible"><button className="icon-button danger" aria-label="Delete expense" onClick={async () => { try { await call("DELETE", `/admin/expenses/${encodeURIComponent(x.id)}`); load(); } catch (e) { app.fail(e); } }}><Trash2 /></button></div>
          </div>
        ))}
      </div>}
    </section>
    {adding && <ExpenseSheet close={() => setAdding(false)} done={load} />}
  </>;
}

function ExpenseSheet({ close, done }: { close: () => void; done: () => void }) {
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [recurring, setRecurring] = useState("monthly");
  const [spentOn, setSpentOn] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Add an expense" onClose={close} busy={busy} dirty={!!amount}
      onSubmit={async (finish) => {
        const minor = Math.round(Number(amount) * 100);
        if (!Number.isFinite(minor) || minor <= 0) return setError("Enter an amount above zero.");
        if (!category.trim()) return setError("Enter a category.");
        setBusy(true); setError("");
        try { await call("POST", "/admin/expenses", { amount_minor: minor, currency, category: category.trim(), description, spent_on: spentOn, recurring }); done(); setBusy(false); finish(); }
        catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Add expense" />}>
      <div className="row"><Field label="Amount"><input className="input" inputMode="decimal" autoFocus placeholder="20.00" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Currency"><Select label="Currency" value={currency} onChange={setCurrency} options={[{ value: "USD", label: "USD $" }, { value: "NGN", label: "NGN ₦" }]} /></Field></div>
      <Field label="Category"><input className="input" placeholder="vps" value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
      <Field label="Repeats"><Select label="Repeats" value={recurring} onChange={setRecurring} options={[{ value: "once", label: "Once" }, { value: "monthly", label: "Monthly" }, { value: "yearly", label: "Yearly" }]} /></Field>
      <Field label="Date"><input className="input" type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} /></Field>
      <Field label="Description"><input className="input" placeholder="Hetzner CX22" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

function Operators() {
  const app = useApp();
  const [list, setList] = useState<Operator[] | null>(null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { call<{ operators: Operator[] }>("GET", "/admin/operators").then((r) => setList(r.operators ?? [])).catch(app.fail); }, [app.fail]);
  useEffect(load, [load]);
  useChanged(load);
  if (!list) return <Loading />;
  return <section className="panel">
    <div className="panel-head"><h2>Operators</h2><button className="button secondary small" onClick={() => setAdding(true)}><UserPlus />Add operator</button></div>
    <div className="table operators">
      <div className="thead"><span>Person</span><span>Role</span><span /></div>
      {list.map((o) => (
        <div className="trow" key={o.id}>
          <span>{o.name ? `${o.name} · ` : ""}{o.email}</span><span>{o.role}{o.from_env && <span className="badge">ENVI_ADMINS</span>}</span>
          <div className="row-actions visible">{!o.from_env && <button className="icon-button danger" aria-label={`Remove ${o.email}`} onClick={async () => { try { await call("DELETE", `/admin/operators/${encodeURIComponent(o.id)}`); load(); } catch (e) { app.fail(e); } }}><Trash2 /></button>}</div>
        </div>
      ))}
    </div>
    {adding && <OperatorSheet close={() => setAdding(false)} done={load} />}
  </section>;
}

function OperatorSheet({ close, done }: { close: () => void; done: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("announcer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Add an operator" onClose={close} busy={busy} dirty={!!email}
      onSubmit={async (finish) => {
        setBusy(true); setError("");
        try { await call("POST", "/admin/operators", { email: email.trim(), name: name.trim(), role }); done(); setBusy(false); finish(); }
        catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Add operator" />}>
      <Field label="Email"><input className="input" type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Role"><Select label="Role" value={role} onChange={setRole} options={[{ value: "announcer", label: "Announcer: sends announcements" }, { value: "admin", label: "Admin: everything here" }]} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

function Announce() {
  const app = useApp();
  const [data, setData] = useState<{ announcements: Announcement[]; recipients: number } | null>(null);
  const [writing, setWriting] = useState(false);
  const load = useCallback(() => { call<{ announcements: Announcement[]; recipients: number }>("GET", "/admin/announcements").then(setData).catch(app.fail); }, [app.fail]);
  useEffect(load, [load]);
  useChanged(load);
  if (!data) return <Loading />;
  return <section className="panel">
    <div className="panel-head"><div><h2>Announcements</h2><p className="muted small">Goes to {nf.format(data.recipients)} people who haven't unsubscribed.</p></div>
      <button className="button primary small" onClick={() => setWriting(true)}><Megaphone />Write one</button></div>
    {data.announcements.length === 0 ? <p className="muted">None sent yet.</p> : <div className="timeline">
      {data.announcements.map((a) => (
        <div className="event" key={a.id}><div className="event-icon"><Megaphone /></div>
          <div className="event-body"><strong>{a.subject}</strong><small>{a.sent_by_email} · {a.recipients} sent{a.failures ? `, ${a.failures} failed` : ""}</small></div>
          <span className="event-when">{shortDate(a.created_at)}</span></div>
      ))}
    </div>}
    {writing && <AnnounceSheet recipients={data.recipients} close={() => setWriting(false)} done={load} />}
  </section>;
}

function AnnounceSheet({ recipients, close, done }: { recipients: number; close: () => void; done: () => void }) {
  const app = useApp();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Write an announcement" sub={`An email to ${nf.format(recipients)} people. It can't be unsent.`} onClose={close} busy={busy} dirty={!!subject || !!body}
      onSubmit={async (finish) => {
        if (!subject.trim() || !body.trim()) return setError("Write a subject and a message.");
        setBusy(true); setError("");
        try { await call("POST", "/admin/announcements", { subject: subject.trim(), body, confirm: true }); app.notify("Announcement sent."); done(); setBusy(false); finish(); }
        catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label={`Send to ${nf.format(recipients)}`} disabled={!sure} />}>
      <Field label="Subject"><input className="input" autoFocus value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
      <Field label="Message"><textarea className="input" rows={10} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /><span><strong>Send it to everyone</strong><small>I've read it through.</small></span></label>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}
