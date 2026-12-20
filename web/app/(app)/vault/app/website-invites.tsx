"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Copy, MailPlus } from "@/components/icons";
import { api } from "@/lib/api";
import { vaultOrigin } from "@/lib/vault-origin";

type Invite = { id: string; email: string; sent_at: string | null };

export default function WebsiteInvites({ id }: { id: string }) {
  const resource = `/vault/websites/${encodeURIComponent(id)}/invites`;
  const [records, setRecords] = useState<Invite[]>();
  const [reason, setReason] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [revoke, setRevoke] = useState<Invite>();
  const active = useRef(false);
  const link = useRef<HTMLInputElement>(null);
  const url = new URL(`/portal/${id}`, vaultOrigin).href;

  useEffect(() => {
    const controller = new AbortController();
    if (["localhost", "vault.localhost", "127.0.0.1"].includes(window.location.hostname)) {
      const localUrl = new URL(`/portal/${id}`, window.location.origin).href;
      // Keep the server-rendered canonical URL until after hydration.
      if (link.current) link.current.value = localUrl;
    }
    api<Invite[]>(resource, { signal: controller.signal, cache: "no-store" })
      .then(items => { if (!controller.signal.aborted) setRecords(items); })
      .catch(() => { if (!controller.signal.aborted) setReason("Could not load invitations."); });
    return () => controller.abort();
  }, [id, resource]);

  async function copyLink() {
    const current = link.current?.value ?? url;
    try {
      await navigator.clipboard.writeText(current);
      setFeedback("Portal link copied.");
    } catch {
      link.current?.focus();
      link.current?.select();
      setFeedback("Select and copy the portal link.");
    }
  }

  async function change(method: "POST" | "DELETE", value: string) {
    if (active.current) return false;
    active.current = true;
    setBusy(true);
    setReason("");
    setFeedback("");
    let ok = false;
    try {
      if (method === "POST") {
        await api<Invite>(resource, { method, body: JSON.stringify({ email: value }) });
        setFeedback("Invitation emailed.");
      } else {
        await api(resource + "/" + encodeURIComponent(value), { method });
        setFeedback("Client access revoked.");
        setRevoke(undefined);
      }
      ok = true;
    } catch (error) {
      setReason(error instanceof Error ? error.message : "Could not update the invitation.");
    } finally {
      try {
        setRecords(await api<Invite[]>(resource, { cache: "no-store" }));
      } catch {
        setReason(previous => previous || "Could not refresh invitations.");
      }
      active.current = false;
      setBusy(false);
    }
    return ok;
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email"));
    if (await change("POST", email)) form.reset();
  }

  return <section className="vw-panel vw-website-panel vw-invites" aria-labelledby="vw-invites">
    <h2 id="vw-invites">Client access</h2>
    <div className="vw-invites-body">
      <label htmlFor={`vw-portal-${id}`}>Portal link</label>
      <div className="vw-link-row">
        <input ref={link} id={`vw-portal-${id}`} readOnly defaultValue={url} onFocus={event => event.currentTarget.select()} />
        <button className="button secondary" type="button" onClick={() => void copyLink()}><Copy aria-hidden="true" />Copy link</button>
      </div>
      <p>Paste this link into WhatsApp or email. Clients verify the invited email address each time they open it in a new browser.</p>
      <form onSubmit={send} className="vw-invite-form">
        <label htmlFor={`vw-email-${id}`}>Invite by email</label>
        <div className="vw-link-row">
          <input id={`vw-email-${id}`} name="email" type="email" maxLength={254} placeholder="client@example.com" required />
          <button className="button accent" type="submit" disabled={busy}><MailPlus aria-hidden="true" />Send invite</button>
        </div>
      </form>
      {reason && <p className="form-error" role="alert">{reason}</p>}
      <div role="status" className="vw-website-notice">{feedback}</div>
      <h3>Invited contacts</h3>
      {!records ? (reason ? null : <p role="status">Loading invitations…</p>) : records.length ? <ul className="vw-invite-list">
        {records.map(record => <li key={record.id}>
          <div><strong>{record.email}</strong><small>{record.sent_at ? "Invited" : "Email pending"}</small></div>
          {revoke?.id === record.id ? <div className="vw-revoke">
            <span>End this contact’s access?</span>
            <button className="button secondary" type="button" disabled={busy} onClick={() => setRevoke(undefined)}>Cancel</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => void change("DELETE", record.id)}>Confirm revoke</button>
          </div> : <div className="vw-invite-actions">
            <button className="button ghost" type="button" disabled={busy} onClick={() => void change("POST", record.email)}>Resend</button>
            <button className="button ghost" type="button" disabled={busy} onClick={() => setRevoke(record)}>Revoke</button>
          </div>}
        </li>)}
      </ul> : <p>No invited contacts yet.</p>}
    </div>
  </section>;
}
