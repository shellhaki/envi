// Self-hosted instances: everyone who can sign in, their passwords, and the projects each one has.
import { FolderPlus, KeyRound, Shield, Trash2, UserPlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useChanged } from "../shared";
import { useApp, useIntent } from "../app";
import { Env, envi, errorText, Grant, Member } from "../lib/envi";
import { PERMISSIONS } from "../lib/format";
import { Empty, Field, Loading, MoreMenu, Once, PageHead, Select, Sheet, SheetButtons } from "../ui";

type Revealed = { email: string; password: string; isNew: boolean };

export function UsersPage() {
  const app = useApp();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [giving, setGiving] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [revealed, setRevealed] = useState<Revealed | null>(null);
  const load = useCallback(() => { envi.members().then(setMembers).catch((e) => { setMembers([]); app.fail(e); }); }, [app.fail]);
  useEffect(load, [load]);
  useChanged(load);
  useIntent("invite", () => setAdding(true));

  if (!app.selfHosted || !app.isAdmin) return <div className="page"><PageHead title="Users" /><div className="content"><Empty icon={<Shield />} title="For the instance admin" text="Only the admin of a self-hosted Envi manages users." /></div></div>;

  async function reset(m: Member) {
    try { const r = await envi.resetPassword(m.id); setRevealed({ email: r.email, password: r.password, isNew: false }); } catch (e) { app.fail(e); }
  }
  async function ungrant(g: Grant) {
    try { await envi.removeCollaborator(g.project_id, g.id); app.notify(`Removed ${g.project_name}.`); load(); } catch (e) { app.fail(e); }
  }

  return (
    <div className="page">
      <PageHead title="Users" sub="Everyone who can sign in to this Envi, and what each person can reach." actions={<button className="button primary" onClick={() => setAdding(true)}><UserPlus />Add user</button>} />
      <div className="content">
        {!members ? <Loading /> : (
          <div className="members">
            {members.map((m) => (
              <section className="panel member" key={m.id}>
                <div className="member-head">
                  <span className="avatar">{m.email.slice(0, 2).toUpperCase()}</span>
                  <div className="grow"><strong>{m.email}</strong><small className="muted">{m.role === "admin" ? "Admin" : "Contributor"}</small></div>
                  {m.role !== "admin" && <button className="button secondary small" onClick={() => setGiving(m)}><FolderPlus />Give a project</button>}
                  {m.role !== "admin" && <MoreMenu label={`More for ${m.email}`} items={[
                    { label: "New password", icon: <KeyRound />, run: () => reset(m) },
                    { label: "Remove user", icon: <Trash2 />, danger: true, run: () => setRemoving(m) },
                  ]} />}
                </div>
                {m.role !== "admin" && (m.grants.length ? <div className="grants">
                  {m.grants.map((g) => (
                    <span className="grant" key={g.id}>{g.project_name}<span className="muted">· {g.environment_name || "all non-production"} · {g.permission}</span>
                      <button className="icon-button tiny" aria-label={`Remove ${g.project_name} from ${m.email}`} onClick={() => ungrant(g)}><X /></button></span>
                  ))}
                </div> : <p className="muted small">No projects yet.</p>)}
              </section>
            ))}
          </div>
        )}
      </div>
      {adding && <AddUserSheet close={() => setAdding(false)} added={(r) => { setRevealed({ ...r, isNew: true }); load(); }} />}
      {giving && <GiveSheet member={giving} close={() => setGiving(null)} done={load} />}
      {removing && <Sheet title={`Remove ${removing.email}?`} sub="They can't sign in any more; their sessions, API keys and grants stop working." onClose={() => setRemoving(null)}
        onSubmit={async (done) => { try { await envi.removeMember(removing.id); app.notify(`Removed ${removing.email}.`); load(); done(); } catch (e) { app.fail(e); } }}
        footer={(_, cancel) => <SheetButtons cancel={cancel} busy={false} label="Remove user" danger />}><p className="muted">Secrets they already copied stay with them; rotate anything sensitive.</p></Sheet>}
      {revealed && <Sheet title={revealed.isNew ? `${revealed.email} can sign in` : `New password for ${revealed.email}`} sub="Give them this password yourself. It is shown only now." onClose={() => setRevealed(null)}
        footer={(done) => <button type="button" className="button primary" onClick={done}>Done</button>}>
        <Once value={revealed.password} note={<>They can change it in Settings. From the CLI: <code>envi set-url {app.apiUrl}</code>, then <code>envi auth</code>.</>} />
      </Sheet>}
    </div>
  );
}

function AddUserSheet({ close, added }: { close: () => void; added: (r: { email: string; password: string }) => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Sheet title="Add a user" sub="They get a generated password, shown once, for you to pass on." onClose={close} busy={busy} dirty={!!email}
      onSubmit={async (done) => {
        setBusy(true); setError("");
        try { const r = await envi.addMember(email.trim()); setBusy(false); done(); added(r); } catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Add user" />}>
      <Field label="Email"><input className="input" type="email" autoFocus placeholder="teammate@company.com" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}

function GiveSheet({ member, close, done }: { member: Member; close: () => void; done: () => void }) {
  const app = useApp();
  const projects = app.projects ?? [];
  const [projectId, setProjectId] = useState(app.project?.ID ?? projects[0]?.ID ?? "");
  const [envs, setEnvs] = useState<Env[]>([]);
  const [envId, setEnvId] = useState("");
  const [permission, setPermission] = useState("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    envi.environments(projectId).then((l) => { if (live) { setEnvs(l); setEnvId(""); } }).catch(() => {});
    return () => { live = false; };
  }, [projectId]);
  return (
    <Sheet title={`Give ${member.email} a project`} sub="All non-production environments, or one environment, production included." onClose={close} busy={busy}
      onSubmit={async (finish) => {
        setBusy(true); setError("");
        try { await envi.grant(projectId, member.id, permission, envId); app.notify(`Gave ${member.email} access.`); done(); setBusy(false); finish(); }
        catch (e) { setBusy(false); setError(errorText(e)); }
      }}
      footer={(_, cancel) => <SheetButtons cancel={cancel} busy={busy} label="Give access" disabled={!projectId} />}>
      <Field label="Project"><Select label="Project" value={projectId} onChange={setProjectId} options={projects.map((p) => ({ value: p.ID, label: p.Name }))} /></Field>
      <Field label="Environment"><Select label="Environment" value={envId} onChange={setEnvId} options={[{ value: "", label: "All non-production" }, ...envs.map((e) => ({ value: e.ID, label: e.Production ? `${e.Name} (production)` : e.Name }))]} /></Field>
      <Field label="Access"><Select label="Access" value={permission} onChange={setPermission} options={PERMISSIONS} /></Field>
      {error && <p className="error-text" role="alert">{error}</p>}
    </Sheet>
  );
}
