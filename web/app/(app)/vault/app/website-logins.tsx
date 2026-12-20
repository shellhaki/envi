"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Plus } from "@/components/icons";
import { api } from "@/lib/api";

type Login = { id: string; label: string; username: string; shared_with: string[] };
type Invite = { id: string; email: string; sent_at: string | null };

export default function WebsiteLogins({ id, published }: { id: string; published: boolean }) {
  const base = `/vault/websites/${encodeURIComponent(id)}`;
  const [logins, setLogins] = useState<Login[]>();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const locked = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    Promise.all([api<Login[]>(base + "/logins", options), api<Invite[]>(base + "/invites", options)])
      .then(([rows, contacts]) => {
        if (!controller.signal.aborted) {
          setLogins(rows);
          setInvites(contacts.filter(item => item.sent_at));
        }
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load sample logins and contacts.");
      });
    return () => controller.abort();
  }, [base]);

  async function change(path: string, method: "POST" | "DELETE", body: object | undefined, success: string) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await api(base + path, { method, body: body && JSON.stringify(body) });
      setLogins(await api<Login[]>(base + "/logins", { cache: "no-store" }));
      setNotice(success);
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update the sample login.");
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (await change("/logins", "POST", { label: new FormData(form).get("label") }, "Sample login added. Agency only.")) form.reset();
  }

  async function share(event: FormEvent<HTMLFormElement>, login: Login) {
    event.preventDefault();
    const form = event.currentTarget;
    const invite_id = new FormData(form).get("invite");
    if (await change(`/logins/${login.id}/shares`, "POST", { invite_id }, "Sample login shared with the selected contact.")) form.reset();
  }

  return <section className="vw-panel vw-website-panel vw-sample-logins" aria-labelledby="vw-sample-logins">
    <h2 id="vw-sample-logins"><KeyRound aria-hidden="true" />Sample logins</h2>
    <p>New logins are agency-only. Share each one with a named contact when ready. Use fictional labels only.</p>
    <form onSubmit={add} className="vw-sample-form">
      <label htmlFor="vw-login-label">Sample login name</label>
      <div className="vw-link-row">
        <input id="vw-login-label" name="label" maxLength={120} required placeholder="Example: Website editor" />
        <button className="button accent" type="submit" disabled={busy || !logins}><Plus aria-hidden="true" />Add sample login</button>
      </div>
    </form>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="vw-website-notice" role="status">{notice}</div>
    {!logins ? (!error && <p role="status">Loading sample logins…</p>) : logins.length === 0 ? <p>No sample logins yet.</p> :
      <ul className="vw-sample-list">
        {logins.map(login => {
          const shared = invites.filter(invite => login.shared_with.includes(invite.id));
          const choices = invites.filter(invite => !login.shared_with.includes(invite.id));
          return <li key={login.id}>
            <div className="vw-sample-head">
              <div><h3>{login.label}</h3><span>{login.username}</span></div>
              <span className="vw-status">{shared.length ? `Shared with ${shared.length}` : "Agency only"}</span>
            </div>
            {shared.map(invite => <div className="vw-sample-grant" key={invite.id}>
              <span>{invite.email}</span>
              <button className="button ghost" type="button" disabled={busy} aria-label={`Stop sharing with ${invite.email}`}
                onClick={() => void change(`/logins/${login.id}/shares/${invite.id}`, "DELETE", undefined, "Contact’s login access removed.")}>Stop sharing</button>
            </div>)}
            {published && choices.length > 0 ? <form onSubmit={event => void share(event, login)}>
              <label htmlFor={`vw-share-${login.id}`}>Share with a contact</label>
              <div className="vw-link-row">
                <select id={`vw-share-${login.id}`} name="invite" defaultValue="" required>
                  <option value="" disabled>Choose an invited contact</option>
                  {choices.map(invite => <option key={invite.id} value={invite.id}>{invite.email}</option>)}
                </select>
                <button className="button secondary" type="submit" disabled={busy}>Share login</button>
              </div>
            </form> : !published || !invites.length ? <p>Publish the handoff and invite a contact before sharing.</p> : null}
          </li>;
        })}
      </ul>}
  </section>;
}
