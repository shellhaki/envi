"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, CalendarDays, Globe2, LayoutDashboard, Mail, ShieldCheck } from "lucide-react";

import SharedLogins, { type SharedLogin } from "./shared-logins";

type Snapshot = {
  client_name: string; name: string; domain: string;
  live_url: string; admin_url: string; renewal_date: string | null; support_email: string;
};
type Portal = { snapshot: Snapshot; logins?: SharedLogin[] };

export default function ClientPortal({ id }: { id: string }) {
  const [portal, setPortal] = useState<Portal | null>();
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, refresh] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const resource = `/api/vault/portal/${id}`;

  useEffect(() => {
    let controller: AbortController;
    const load = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      fetch(resource, { signal, cache: "no-store" }).then(async response => {
        if (signal.aborted) return;
        if (response.status === 401) {
          setPortal(null);
          setChallenge("");
        } else if (response.ok) {
          const data = await response.json() as Portal;
          if (!signal.aborted) setPortal(data);
        } else {
          throw new Error("Could not load the handoff. Try again.");
        }
      }).catch(() => {
        if (!signal.aborted) {
          setPortal(null);
          setError("Could not load the handoff. Try again.");
        }
      });
    };
    const pageReturn = (event: PageTransitionEvent) => { if (event.persisted) load(); };
    load();
    window.addEventListener("pageshow", pageReturn);
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", pageReturn);
    };
  }, [resource, reload]);

  useEffect(() => { if (challenge && !portal) codeInput.current?.focus(); }, [challenge, portal]);
  useEffect(() => { if (portal) heading.current?.focus(); }, [portal]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(resource, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(challenge
          ? { action: "verify", challenge, code: form.get("code") }
          : { action: "request", email: form.get("email") }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not verify your email.");
      if (challenge) {
        setChallenge("");
        setPortal(undefined);
        refresh(n => n + 1);
      } else {
        setChallenge(data.challenge);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not verify your email.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(resource, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setPortal(null);
      setChallenge("");
    } catch {
      setError("Could not sign out. Try again.");
    } finally { setBusy(false); }
  }

  const site = portal?.snapshot;
  return <>
    <div className="handoff-heading">
      {site && <div className="handoff-byline">{site.client_name}</div>}
      <h1 ref={heading} tabIndex={-1}>Your website details</h1>
    </div>
    {portal === undefined ? <p role="status">Opening handoff…</p> : site ? <>
      <section className="handoff-card" aria-labelledby="client-site">
        <h2 id="client-site">{site.name}</h2>
        <ul className="handoff-links">
          <li><Globe2 aria-hidden="true" /><div><span>Domain</span><strong>{site.domain}</strong>
            {site.live_url && <a href={site.live_url}>Open website <ArrowUpRight aria-hidden="true" /></a>}</div></li>
          {site.renewal_date && <li><CalendarDays aria-hidden="true" /><div><span>Domain renewal</span><strong>{site.renewal_date}</strong></div></li>}
          {site.admin_url && <li><LayoutDashboard aria-hidden="true" /><div><span>Admin dashboard</span><a href={site.admin_url}>Open dashboard <ArrowUpRight aria-hidden="true" /></a></div></li>}
          {site.support_email && <li><Mail aria-hidden="true" /><div><span>Support</span><a href={`mailto:${site.support_email}`}>{site.support_email}</a></div></li>}
        </ul>
      </section>
      <SharedLogins logins={portal.logins ?? []} resource={resource} />
      <div className="vault-client-footer">
        <p className="handoff-note">Keep this link to find your handoff again.</p>
        <button className="button secondary" type="button" onClick={() => void signOut()} disabled={busy}>Sign out</button>
      </div>
      {error && <p role="alert" className="handoff-error">{error}</p>}
    </> : <section className="handoff-card" aria-labelledby="client-verify">
      <div className="handoff-card-head"><h2 id="client-verify">{challenge ? "Enter your code" : "Verify your email"}</h2><ShieldCheck aria-hidden="true" /></div>
      <p className="handoff-explain">{challenge
        ? "If the address was invited, we sent a six-digit code. It expires in 10 minutes."
        : "Use the email address your agency invited. We’ll send a one-time code."}</p>
      <form onSubmit={submit} key={challenge ? "code" : "email"}>
        {challenge ? <>
          <label htmlFor="client-code">Verification code</label>
          <input ref={codeInput} className="handoff-input" id="client-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
        </> : <>
          <label htmlFor="client-email">Invited email</label>
          <input className="handoff-input" id="client-email" name="email" type="email" autoComplete="email" autoCapitalize="none" maxLength={254} required />
        </>}
        {error && <p role="alert" className="handoff-error">{error}</p>}
        <button className="button accent handoff-open" type="submit" disabled={busy}>
          {busy ? "Please wait…" : challenge ? "Open website details" : "Send verification code"}<ArrowRight aria-hidden="true" />
        </button>
        {challenge && <button className="button ghost vault-client-reset" type="button" disabled={busy} onClick={() => { setChallenge(""); setError(""); }}>
          Use another email or request a new code
        </button>}
      </form>
    </section>}
  </>;
}
