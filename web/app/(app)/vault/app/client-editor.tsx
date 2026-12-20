"use client";

import { useRef, useState, type FormEvent } from "react";
import { Pencil, Plus } from "@/components/icons";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import type { AgencyClient, AgencyWebsite, WebsiteDraft } from "./client-data";

type Props =
  | { kind: "client"; onSaved: (client: AgencyClient) => void }
  | { kind: "website"; clientId: string; onSaved: (site: AgencyWebsite) => void }
  | { kind: "draft"; site: WebsiteDraft; onSaved: (site: WebsiteDraft) => void };

export default function ClientEditor(props: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const client = props.kind === "client";
  const draft = props.kind === "draft" ? props.site : undefined;
  const title = client ? "Add client" : draft ? "Edit draft" : "Add website";
  const Icon = draft ? Pencil : Plus;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    const body = JSON.stringify({ ...Object.fromEntries(new FormData(event.currentTarget)), ...(draft ? { revision: draft.revision } : {}) });
    try {
      if (props.kind === "client") {
        props.onSaved(await api<AgencyClient>("/vault/clients", { method: "POST", body }));
      } else if (props.kind === "draft") {
        props.onSaved(await api<WebsiteDraft>(`/vault/websites/${encodeURIComponent(props.site.id)}`, { method: "PUT", body }));
      } else {
        props.onSaved(await api<AgencyWebsite>(`/vault/clients/${encodeURIComponent(props.clientId)}/websites`, { method: "POST", body }));
      }
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <>
    <button type="button" className={`button ${draft ? "secondary" : "accent"}`} onClick={() => { setError(""); setOpen(true); }}><Icon aria-hidden="true" />{title}</button>
    {open && <Sheet title={title} busy={busy} onClose={() => setOpen(false)}>
      <form className="vw-editor" onSubmit={save}>
        <label>{client ? "Client name" : "Website name"}<input name="name" defaultValue={draft?.name} maxLength={120} required autoFocus /></label>
        {client ? <>
          <label>Contact name <small>optional</small><input name="contact_name" maxLength={120} /></label>
          <label>Contact email <small>optional</small><input name="contact_email" type="email" maxLength={254} /></label>
        </> : <>
          <label>Domain<input name="domain" defaultValue={draft?.domain} maxLength={253} autoCapitalize="none" placeholder="example.com" required /></label>
          <label>Live site URL <small>optional</small><input name="live_url" defaultValue={draft?.live_url} type="url" maxLength={2048} placeholder="https://example.com" /></label>
          <label>Admin dashboard URL <small>optional</small><input name="admin_url" defaultValue={draft?.admin_url} type="url" maxLength={2048} /></label>
          <label>Domain renewal date <small>optional</small><input name="renewal_date" defaultValue={draft?.renewal_date ?? ""} type="date" /></label>
          <label>Support email <small>optional</small><input name="support_email" defaultValue={draft?.support_email} type="email" maxLength={254} /></label>
        </>}
        {error && <p role="alert" className="form-error">{error}</p>}
        <button type="submit" className="button accent" disabled={busy}>{busy ? "Saving…" : client ? "Save client" : draft ? "Save draft" : "Save website"}</button>
      </form>
    </Sheet>}
  </>;
}
