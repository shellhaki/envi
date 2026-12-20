"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, FileText, FolderLock, KeyRound, LockKeyhole, MailPlus, Plus } from "@/components/icons";
import Sheet from "@/components/sheet";
import { api } from "@/lib/api";
import { personalItemsUrl, type PersonalItems, type PersonalSummary } from "./personal-data";
import PersonalItem from "./personal-item";
import "./personal.css";

type Role = "owner" | "editor" | "viewer";
type Vault = { id: string; name: string; role: Role };
type Person = { id: string; email: string; role: Role; accepted: boolean; sent_at: string | null; expires_at: string };
type Invitation = { name: string; role: Role; email: string };
type Detail = { vault: Vault; people: Person[]; items: PersonalSummary[] } | { invitation: Invitation };

const root = "/vault/personal/shared";
const url = (id?: string) => "?workspace=personal&view=shared" + (id ? "&vault=" + encodeURIComponent(id) : "");
const displayRole = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

function useAction(onRefresh?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saving = useRef(false);
  async function run<T>(path: string, method: string, body: object | undefined, done: (result: T) => void, success = "") {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api<T>(path, { method, body: body && JSON.stringify(body) });
      done(result);
      setNotice(success);
      onRefresh?.();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save the change.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return { busy, error, notice, run, clear: () => { setError(""); setNotice(""); } };
}

type LoadError = { message: string; code?: number };
function useData<T>(path: string) {
  const [data, setData] = useState<T>();
  const [failure, setFailure] = useState<LoadError>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal, cache: "no-store" })
      .then(result => { if (!controller.signal.aborted) setData(result); })
      .catch((error: Error & { status?: number }) => {
        if (!controller.signal.aborted) {
          setData(undefined);
          setFailure({
            code: error.status,
            message: error.status === 401 ? "Sign in with your Envi account." : "Could not open this shared vault. Check the invitation or your access.",
          });
        }
      });
    return () => controller.abort();
  }, [path, attempt]);
  return { data, failure, reload: () => { setFailure(undefined); retry(count => count + 1); } };
}

function LoadMessage({ failure, retry, id }: { failure?: LoadError; retry: () => void; id?: string }) {
  if (!failure) return <p role="status">Loading shared vaults…</p>;
  return <>
    <p role="alert">{failure.message}</p>
    {failure.code === 401
      ? <a className="button accent" href={"/auth?next=" + encodeURIComponent("/vault/app" + url(id))}>Sign in to Envi</a>
      : <button type="button" className="button secondary" onClick={retry}>Try again</button>}
  </>;
}

function Feedback({ error, notice }: { error: string; notice: string }) {
  return <>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="vp-feedback" role="status">{notice}</div>
  </>;
}

function VaultIndex() {
  const { data, failure, reload } = useData<Vault[]>(root);
  const [open, setOpen] = useState(false);
  const action = useAction();
  return <>
    <div className="vw-page-head">
      <div><h1>Shared vaults</h1><p className="vw-description">Share fictional samples with people you invite.</p></div>
      {data && <button type="button" className="button accent" onClick={() => { action.clear(); setOpen(true); }}><Plus aria-hidden="true" />New shared vault</button>}
    </div>
    {!data ? <LoadMessage failure={failure} retry={reload} /> : <section className="vw-panel" aria-label="Your shared vaults">
      {data.length ? <ul>{data.map(vault => <li key={vault.id}>
        <a className="vw-client-row" href={url(vault.id)}>
          <span className="vp-type-icon"><FolderLock aria-hidden="true" /></span>
          <span className="vw-client-name"><strong>{vault.name}</strong><small>Shared Personal vault</small></span>
          <span className="vw-status">{displayRole[vault.role]}</span><ChevronRight aria-hidden="true" />
        </a>
      </li>)}</ul> : <div className="vw-empty"><h2>No shared vaults yet</h2><p>Create a vault to share samples with named contacts.</p></div>}
    </section>}
    {open && <Sheet title="New shared vault" busy={action.busy} onClose={() => setOpen(false)}>
      <form className="vw-editor" onSubmit={event => {
        event.preventDefault();
        const name = new FormData(event.currentTarget).get("name");
        void action.run<Vault>(root, "POST", { name }, vault => window.location.assign(url(vault.id)));
      }}>
        <label>Vault name<input name="name" required maxLength={80} placeholder="Household" autoFocus /></label>
        <Feedback error={action.error} notice={action.notice} />
        <button className="button accent" disabled={action.busy}>{action.busy ? "Creating…" : "Create vault"}</button>
      </form>
    </Sheet>}
  </>;
}

function InvitationForm({ invitation, resource, reload }: { invitation: Invitation; resource: string; reload: () => void }) {
  const action = useAction(reload);
  return <>
    <h1>Join {invitation.name}</h1>
    <p className="vw-description">You were invited as {displayRole[invitation.role]} at {invitation.email}.</p>
    <form className="vw-panel vw-editor vp-shared-form" onSubmit={event => {
      event.preventDefault();
      void action.run(resource + "/accept", "POST", { code: new FormData(event.currentTarget).get("code") }, () => {});
    }}>
      <label>Email invitation code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required /></label>
      <Feedback error={action.error} notice={action.notice} />
      <button className="button accent" disabled={action.busy}>{action.busy ? "Checking…" : "Accept invitation"}</button>
    </form>
  </>;
}

function SharedContents({ data, resource, reload }: { data: Exclude<Detail, { invitation: Invitation }>; resource: string; reload: () => void }) {
  const { vault, people, items } = data;
  const [selected, select] = useState<string>();
  const [sharing, showShare] = useState(false);
  const [inviting, showInvite] = useState(false);
  const [revoke, confirmRevoke] = useState<Person>();
  const privateItems = useData<PersonalItems>(personalItemsUrl);
  const action = useAction(reload);
  const owner = vault.role === "owner";
  const editable = vault.role !== "viewer";
  const item = items.find(item => item.id === selected);
  const choices = privateItems.data?.items.filter(item => !items.some(shared => shared.sample_key === item.sample_key)) ?? [];
  const submit = (event: FormEvent<HTMLFormElement>, suffix: string, close: () => void, message: string) => {
    event.preventDefault();
    void action.run(resource + suffix, "POST", Object.fromEntries(new FormData(event.currentTarget)), close, message);
  };

  return <>
    <div className="vw-page-head vp-page-head">
      <div><h1>{vault.name}</h1><p className="vw-description"><LockKeyhole aria-hidden="true" /> Shared vault · {displayRole[vault.role]} · Sample data</p></div>
      <div className="vp-shared-buttons">
        {owner && <button type="button" className="button secondary" onClick={() => { action.clear(); showInvite(true); }}><MailPlus aria-hidden="true" />Invite</button>}
        {editable && <button type="button" className="button accent" onClick={() => { action.clear(); showShare(true); }}><Plus aria-hidden="true" />Share a sample</button>}
      </div>
    </div>
    <Feedback error={action.error} notice={action.notice} />
    <div className="vw-panel vp-browser" data-detail={Boolean(item)}>
      <section className="vp-list" aria-labelledby="vp-shared-items">
        <div className="vp-list-tools"><h2 id="vp-shared-items">Shared items</h2></div>
        {items.length ? <ul className="vp-items">{items.map(item => {
          const Icon = item.kind === "login" ? KeyRound : FileText;
          return <li key={item.id}><button type="button" className="vp-item-row" aria-pressed={selected === item.id} onClick={() => select(item.id)}>
            <span className="vp-type-icon"><Icon aria-hidden="true" /></span>
            <span><strong>{item.title}</strong><small>{item.kind === "note" ? "Shared note" : item.subtitle}</small></span>
            <ChevronRight aria-hidden="true" />
          </button></li>;
        })}</ul> : <div className="vw-empty"><h2>No shared samples yet</h2><p>Items appear here after an owner or editor shares them.</p></div>}
      </section>
      {item ? <PersonalItem key={item.id} item={{ ...item, subtitle: item.kind === "note" ? "Shared note" : item.subtitle }}
        sharedName={vault.name} itemsUrl={resource + "/items"} onBack={() => select(undefined)} onRemove={editable ? itemId => {
          select(undefined);
          reload();
          // PersonalItem removes only this vault's mounted item path.
          void itemId;
        } : undefined} /> : <div className="vp-idle"><FolderLock aria-hidden="true" /><p>Select a shared item to view its details.</p></div>}
    </div>

    <section className="vw-panel vp-people" aria-labelledby="vp-people">
      <h2 id="vp-people">People with access</h2>
      <ul>
        <li><strong>Vault owner{owner ? " (you)" : ""}</strong><span className="vw-status">Owner</span></li>
        {people.map(person => <li key={person.id}>
          <div><strong>{person.email}</strong><small>{person.accepted ? "Accepted" : person.sent_at ? "Invited" : "Email pending"}</small></div>
          <span className="vw-status">{displayRole[person.role]}</span>
          {owner && <button className="button ghost" type="button" onClick={() => { action.clear(); confirmRevoke(person); }}>Revoke</button>}
        </li>)}
      </ul>
    </section>

    {inviting && <Sheet title="Invite to shared vault" busy={action.busy} onClose={() => showInvite(false)}>
      <form className="vw-editor vp-shared-fields" onSubmit={event => submit(event, "/invites", () => showInvite(false), "Invitation emailed.")}>
        <label>Email address<input type="email" name="email" required maxLength={254} autoFocus /></label>
        <label>Role<select name="role" defaultValue="viewer"><option value="viewer">Viewer</option><option value="editor">Editor</option></select></label>
        <p>Viewers can read shared samples. Editors can also add or remove shared copies.</p>
        <Feedback error={action.error} notice="" />
        <button className="button accent" disabled={action.busy}>{action.busy ? "Sending…" : "Send invitation"}</button>
      </form>
    </Sheet>}
    {sharing && <Sheet title="Share a sample" busy={action.busy} onClose={() => showShare(false)}>
      <form className="vw-editor vp-shared-fields" onSubmit={event => submit(event, "/items", () => showShare(false), "Shared copy added.")}>
        <p>The owner and accepted members of {vault.name} can view this copy. Pending invitees can view it after accepting. The original stays in My Vault.</p>
        {choices.length ? <label htmlFor="vp-private-sample">Sample from My Vault
          <select id="vp-private-sample" name="private_item_id" defaultValue="" required>
            <option value="" disabled>Choose a sample</option>
            {choices.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label> : <p>{privateItems.data ? "No unshared samples are available." : "Loading My Vault…"}</p>}
        <Feedback error={action.error || privateItems.failure?.message || ""} notice="" />
        <button className="button accent" disabled={action.busy || !choices.length}>{action.busy ? "Sharing…" : "Share copy"}</button>
      </form>
    </Sheet>}
    {revoke && <Sheet title="Revoke vault access" busy={action.busy} onClose={() => confirmRevoke(undefined)}>
      <div className="vw-editor">
        <p>{revoke.email} will lose access to {vault.name}. Any samples they previously copied stay with them.</p>
        <Feedback error={action.error} notice="" />
        <button type="button" className="button secondary" disabled={action.busy} onClick={() =>
          void action.run(resource + "/invites/" + revoke.id, "DELETE", undefined, () => confirmRevoke(undefined), "Vault access revoked.")}>Confirm revoke</button>
      </div>
    </Sheet>}
  </>;
}

function SharedDetail({ id }: { id: string }) {
  const resource = root + "/" + encodeURIComponent(id);
  const { data, failure, reload } = useData<Detail>(resource);
  return <>
    <a className="vw-back" href={url()}><ArrowLeft aria-hidden="true" />Shared vaults</a>
    {!data ? <LoadMessage failure={failure} retry={reload} id={id} /> : "invitation" in data
      ? <InvitationForm invitation={data.invitation} resource={resource} reload={reload} />
      : <SharedContents data={data} resource={resource} reload={reload} />}
  </>;
}

export default function PersonalSharedVaults({ id }: { id?: string }) {
  return <div className="vp">{id ? <SharedDetail id={id} /> : <VaultIndex />}</div>;
}
