// A project at a glance: numbers, recent activity, environments, and the common next steps.
import { Activity, ArrowRight, FolderPlus, KeyRound, Layers, Plus, Terminal, Ticket, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useChanged } from "../shared";
import { useApp } from "../app";
import { relativeTime } from "../lib/dotenv";
import { AuditEvent, Collaborator, envi } from "../lib/envi";
import { CopyButton, Empty, Loading, PageHead } from "../ui";
import { Timeline } from "./Activity";
import { DeleteProjectSheet } from "./Projects";
import { NoProject } from "./Secrets";

export function OverviewPage() {
  const app = useApp();
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [people, setPeople] = useState<Collaborator[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const project = app.project;

  const load = useCallback(() => {
    if (!project) return;
    envi.activity(project.OrgID).then(setEvents).catch(() => setEvents([]));
    envi.collaborators(project.ID).then(setPeople).catch(() => setPeople([]));
  }, [project?.ID]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setEvents(null); setPeople(null); load(); }, [load]);
  useChanged(load);

  if (!project) return <NoProject />;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const secrets = app.snap ? Object.keys(app.snap.values).length : null;
  const ask = (page: Parameters<typeof app.go>[0], name: string) => () => { app.go(page); app.ask(name); };

  return (
    <div className="page">
      <PageHead title={`${greeting}.`} sub={<>Here is <strong>{project.Name}</strong> at a glance.</>} />
      <div className="content">
        <div className="stats">
          <Stat icon={<Layers />} label="Environments" value={app.envs?.length} />
          <Stat icon={<KeyRound />} label={`Secrets in ${app.env?.Name ?? "…"}`} value={secrets ?? undefined} />
          <Stat icon={<Users />} label="People with access" value={people ? people.filter((p) => p.status === "active").length : undefined} />
          <Stat icon={<Activity />} label="Last change" value={events ? (events[0] ? relativeTime(events[0].created_at) : "None yet") : undefined} />
        </div>

        <div className="overview-grid">
          <section className="panel">
            <div className="panel-head"><h2>Recent activity</h2><button className="button ghost small" onClick={() => app.go("activity")}>View all<ArrowRight /></button></div>
            {!events ? <Loading rows={4} /> : events.length ? <Timeline events={events.slice(0, 6)} />
              : <Empty icon={<Activity />} title="No activity yet" text="Reads, changes and deletes of secrets show up here." />}
          </section>

          <div className="stack">
            <section className="panel">
              <div className="panel-head"><h2>Environments</h2><button className="button ghost small" onClick={ask("secrets", "new-environment")}><Plus />New</button></div>
              <div className="env-list">
                {app.envs?.map((e) => (
                  <button key={e.ID} className={"env-item" + (e.ID === app.env?.ID ? " active" : "")} onClick={() => { app.pickEnv(e.ID); app.go("secrets"); }}>
                    <span className={"env-dot" + (e.Production ? " prod" : "")} /><span className="grow">{e.Name}</span>
                    {e.Production && <span className="badge prod">Production</span>}<ArrowRight className="faint" />
                  </button>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><h2>Quick actions</h2></div>
              <div className="quick">
                <button onClick={ask("secrets", "new-secret")}><Plus />Add secrets</button>
                <button onClick={ask("secrets", "import")}><Upload />Import a .env file</button>
                {(!app.selfHosted || app.isAdmin) && <button onClick={ask(app.selfHosted ? "users" : "sharing", "invite")}><UserPlus />{app.selfHosted ? "Give someone access" : "Invite a collaborator"}</button>}
                <button onClick={ask("tokens", "new-token")}><Ticket />Create a service token</button>
                {app.canCreateProject && <button onClick={() => app.ask("new-project")}><FolderPlus />New project</button>}
              </div>
            </section>
          </div>
        </div>

        <section className="panel">
          <div className="panel-head"><h2><Terminal />Use it from the terminal</h2></div>
          <div className="cli-steps">
            <Step n={1} text="In the project folder, link it to this project" cmd="envi init" />
            <Step n={2} text="Run your app with the secrets, no .env file on disk" cmd="envi run -- npm start" />
          </div>
        </section>

        {app.ownsProject && <section className="panel danger-zone">
          <div className="panel-head">
            <div><h2>Delete {project.Name}</h2><p className="muted small">Removes every environment, secret and grant in it.</p></div>
            <button className="button danger-outline" onClick={() => setDeleting(true)}><Trash2 />Delete project</button>
          </div>
        </section>}
      </div>
      {deleting && <DeleteProjectSheet close={() => setDeleting(false)} />}
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode | undefined }) {
  return <div className="stat"><span className="stat-icon">{icon}</span><span className="stat-label">{label}</span>{value === undefined ? <span className="skeleton stat-skeleton" /> : <strong>{value}</strong>}</div>;
}

function Step({ n, text, cmd }: { n: number; text: string; cmd: string }) {
  return <div className="cli-step"><span className="step-n">{n}</span><span className="grow">{text}</span><code className="cmd">{cmd}</code><CopyButton value={cmd} label={`Copy ${cmd}`} /></div>;
}
