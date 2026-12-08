// Who has access to the project, invitations still waiting, inviting someone new, and requests for access.
import { Check, Clock, Eye, Pencil, Shield, Trash2, UserPlus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useChanged } from "../shared";
import { useApp, useIntent } from "../app";
import { AccessRequest, Collaborator, envi, errorCode, errorText } from "../lib/envi";
import { PERMISSIONS, shortDate } from "../lib/format";
import { Empty, Field, Loading, PageHead, Select, Sheet, SheetButtons } from "../ui";
import { NoProject } from "./Secrets";

const PERM_ICON: Record<string, React.ReactNode> = { read: <Eye />, write: <Pencil />, manage: <Shield /> };

export function SharingPage() {
  const app = useApp();
  const [people, setPeople] = useState<Collaborator[] | null>(null);
  // Open requests on every project you manage, not only this one.
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<Collaborator | null>(null);
  const projectId = app.project?.ID;

  const load = useCallback(() => {
    if (!projectId) return;
    envi.collaborators(projectId).then(setPeople).catch((e) => { setPeople([]); app.fail(e); });
  }, [projectId, app.fail]);
  const loadRequests = useCallback(() => { envi.accessRequests().then(setRequests).catch(() => {}); }, []);
  useEffect(() => { setPeople(null); load(); loadRequests(); }, [load, loadRequests]);
  useChanged(load);
  useChanged(loadRequests);
  useIntent("invite", () => { if (!app.selfHosted) setInviting(true); });

  if (!app.project) return <NoProject />;
  const envName = (id?: string) => (id ? app.envs?.find((e) => e.ID === id)?.Name ?? "one environment" : "All environments");
  const action = app.selfHosted
    ? (app.isAdmin ? <button className="button primary" onClick={() => app.go("users")}><UserPlus />Give access</button> : null)
    : <button className="button primary" onClick={() => setInviting(true)}><UserPlus />Invite</button>;

  return (
    <div className="page">
      <PageHead title="Sharing" sub={<>People with access to <strong>{app.project.Name}</strong>.</>} actions={action} />
      <div className="content">
        {requests.length > 0 && <>
          <h2 className="section-title">Asking for access</h2>
          <div className="table people requests">
            {requests.map((r) => <RequestRow key={r.id} request={r} done={(approved) => { loadRequests(); if (approved && r.project_id === projectId) load(); }} />)}
          </div>
        </>}
        {!people ? <Loading rows={4} /> : people.length === 0
          ? <Empty icon={<UserPlus />} title="Only you so far" text={app.selfHosted ? "People given this project on the Users page show up here." : "Invite someone by email. They get a link and show up here until they accept."} action={action ?? undefined} />
          : <div className="table people">
            <div className="thead"><span>Person</span><span>Environment</span><span>Access</span><span /></div>
            {people.map((c) => (
              <div className="trow" key={c.id}>
                <span className="person"><span className="avatar small">{c.email.slice(0, 2).toUpperCase()}</span>{c.email}</span>
                <span className="muted">{envName(c.environment_id)}</span>
                <span className="perm">{PERM_ICON[c.permission]}{c.permission}
                  {c.status === "pending" ? <span className="badge pending"><Clock />Pending{c.expires_at ? ` until ${shortDate(c.expires_at)}` : ""}</span> : <span className="badge success">Active</span>}
                </span>
                <div className="row-actions visible">
                  <button className="icon-button danger" aria-label={c.status === "pending" ? `Cancel invitation for ${c.email}` : `Remove ${c.email}`} title={c.status === "pending" ? "Cancel invitation" : "Remove access"} onClick={() => setRemoving(c)}><Trash2 /></button>
                </div>
              </div>
            ))}
          </div>}
      </div>
      {inviting && <InviteSheet close={() => setInviting(false)} done={load} />}
      {removing && <RemoveSheet person={removing} close={() => setRemoving(null)} done={load} />}
    </div>
  );
}

// RequestRow is someone who ran envi in a folder with this project's envi.toml and asked to be let in.
function RequestRow({ request: r, done }: { request: AccessRequest; done: (approved: boolean) => void }) {
  const app = useApp();
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const act = async (approve: boolean) => {
    setBusy(true);
    try {
      if (approve) await envi.approveAccess(r.id, permission); else await envi.denyAccess(r.id);
      app.notify(approve ? `${r.email} has ${permission} access to ${r.project_name}.` : `Declined ${r.email}.`);
      done(approve);
    } catch (e) {
      app.fail((e as { status?: number }).status === 402 ? new Error("Your plan doesn't cover another person. Pick a plan in Billing, then approve again.") : e);
    }
    setBusy(false);
  };
  return (
    <div className="trow">
      <span className="person"><span className="avatar small">{r.email.slice(0, 2).toUpperCase()}</span>{r.email}</span>
      <span className="muted">{r.project_name}{r.environment_name ? ` · ${r.environment_name}` : ""}</span>
      <Select label="Access to give" value={permission} onChange={setPermission} options={PERMISSIONS} />
      <div className="row-actions visible">
        <button className="button primary small" disabled={busy} onClick={() => act(true)}><Check />Approve</button>
        <button className="button secondary small" disabled={busy} onClick={() => act(false)}>Decline</button>
      </div>
    </div>
  );
}

function InviteSheet({ close, done }: { close: () => void; done: () => void }) {
  const app = useApp();
  const [email, setEmail] = useState("");
  const [envId, setEnvId] = useState(app.env?.ID ?? "");
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Invite someone" sub={`They get an email with a link to ${app.project?.Name}.`} onClose={close} busy={busy} dirty={!!email}
      onSubmit={async (finish) => {
        if (!email.includes("@")) return setError("Enter their email address.");
        setBusy(true); setError("");
        try {
          await envi.invite(app.project!.ID, email.trim(), envId, permission);
          app.notify(`Invited ${email.trim()}.`);
          done(); setBusy(false); finish();
        } catch (e) {
          setBusy(false);
          setError(errorCode(e) === "payment_required" || (e as { status?: number }).status === 402
            ? "Your plan doesn't cover another person. Pick a plan in Billing, then invite again." : errorText(e));
        }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Send invitation" />}>
      <Field label="Email"><input className="input" type="email" autoFocus placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Field label="Environment"><Select label="Environment" value={envId} onChange={setEnvId} options={(app.envs ?? []).map((e) => ({ value: e.ID, label: e.Production ? `${e.Name} (production)` : e.Name }))} /></Field>
      <Field label="Access"><Select label="Access" value={permission} onChange={setPermission} options={PERMISSIONS} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

function RemoveSheet({ person, close, done }: { person: Collaborator; close: () => void; done: () => void }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);
  const pending = person.status === "pending";
  return (
    <Sheet title={pending ? "Cancel invitation?" : `Remove ${person.email}?`} sub={pending ? `The link sent to ${person.email} stops working.` : "They lose access to this project at once. Secrets they already copied stay with them, so rotate anything sensitive."}
      onClose={close} busy={busy}
      onSubmit={async (finish) => {
        setBusy(true);
        try {
          if (pending) await envi.cancelInvitation(app.project!.ID, person.id);
          else await envi.removeCollaborator(app.project!.ID, person.id);
          app.notify(pending ? "Invitation cancelled." : `Removed ${person.email}.`);
          done(); setBusy(false); finish();
        } catch (e) { setBusy(false); app.fail(e); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label={pending ? "Cancel invitation" : "Remove access"} danger />}>
      <p className="person"><span className="avatar small">{person.email.slice(0, 2).toUpperCase()}</span>{person.email}</p>
    </Sheet>
  );
}
