import { ArrowRight, ChevronRight, Eye, Folder, Layers, Pencil, Plus, Trash2 } from "@/components/icons";
import Link from "next/link";
import Greeting from "@/components/greeting";
import { relativeTime } from "@/lib/utils";

// Overview (Vercel-style layout in Envi tokens): a big greeting, a ruled stat
// row, then recent activity beside a compact project list. Hairlines and
// type hierarchy do the work; ember is reserved for the primary action.

export type OverviewProject = { ID: string; Name: string; Description: string; Kind?: string; Environments: number };
export type OverviewEvent = { action: string; target_type: string; target_id: string; actor: string; created_at: string };

function actionLabel(a: string) {
  const m: Record<string, string> = { "secret.read": "Read secrets", "secret.write": "Updated secrets", "secret.delete": "Deleted a secret" };
  return m[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function StatDate({ iso }: { iso: string }) {
  const d = new Date(iso);
  const label = Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  return <span title={Number.isNaN(d.getTime()) ? undefined : d.toLocaleString()}>{label}</span>;
}

export default function Overview({
  name, canCreate, loading, projects, secretCount, events, onNewProject, onOpenProject,
}: {
  name: string;
  canCreate: boolean;
  loading: boolean;
  projects: OverviewProject[];
  secretCount: number | null;
  events: OverviewEvent[];
  onNewProject: () => void;
  onOpenProject: (id: string) => void;
}) {
  const lastActive = events[0]?.created_at ?? null;
  const shownEvents = events.slice(0, 6);
  const shownProjects = projects.slice(0, 6);
  return (
    <div className="ov">
      <header className="ov-head">
        <Greeting name={name} />
        {canCreate && projects.length > 0 && <button type="button" className="button accent" onClick={onNewProject}><Plus aria-hidden="true" />New project</button>}
      </header>

      <dl className="ov-stats">
        <div>
          <dt>Total projects</dt>
          <dd>{loading ? "—" : projects.length}</dd>
        </div>
        <div>
          <dt>Secrets</dt>
          <dd>{secretCount ?? "—"}</dd>
          <small>across all projects</small>
        </div>
        <div>
          <dt>Last active</dt>
          <dd className="ov-stat-date">{lastActive ? <StatDate iso={lastActive} /> : "—"}</dd>
          {lastActive && <small>{relativeTime(lastActive)}</small>}
        </div>
      </dl>

      {!loading && projects.length === 0 ? (
        <div className="ov-empty">
          <Folder aria-hidden="true" />
          <strong>No projects yet</strong>
          <p>{canCreate ? "Create a project to hold your first secrets." : "Ask your administrator for access to a project."}</p>
          {canCreate && <button type="button" className="button accent" onClick={onNewProject}><Plus aria-hidden="true" />New project</button>}
        </div>
      ) : (
        <div className="ov-grid">
          <section className="ov-panel" aria-label="Recent activity">
            <div className="ov-panel-head">
              <h2>Recent activity</h2>
              <Link href="/dashboard/activity">View audit log<ArrowRight aria-hidden="true" /></Link>
            </div>
            {loading ? (
              <div className="ov-pad"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>
            ) : shownEvents.length ? shownEvents.map((x, i) => {
              const kind = x.action.includes("delete") ? "delete" : x.action.includes("write") ? "write" : "read";
              const Icon = kind === "delete" ? Trash2 : kind === "write" ? Pencil : Eye;
              return (
                <div className="ov-row ov-feed-row" key={i}>
                  <span className={"activity-icon " + kind}><Icon aria-hidden="true" /></span>
                  <span className="ov-row-main">
                    <strong>{actionLabel(x.action)}</strong>
                    <small>{x.actor || "Service token"} · {x.target_type}{x.target_id ? <> · <code>{x.target_id.slice(0, 8)}</code></> : null}</small>
                  </span>
                  <time className="ov-when" dateTime={x.created_at} title={new Date(x.created_at).toLocaleString()}>{relativeTime(x.created_at)}</time>
                </div>
              );
            }) : (
              <p className="ov-panel-empty">No activity yet — reads and changes will show up here.</p>
            )}
          </section>

          <section className="ov-panel" aria-label="Projects">
            <div className="ov-panel-head">
              <h2>Projects</h2>
              <Link href="/dashboard/projects">All projects<ArrowRight aria-hidden="true" /></Link>
            </div>
            {loading ? (
              <div className="ov-pad"><span className="skeleton" /><span className="skeleton" /><span className="skeleton" /></div>
            ) : shownProjects.map((p) => (
              <button type="button" className="ov-row" key={p.ID} onClick={() => onOpenProject(p.ID)}>
                <span className="ov-ico"><Folder aria-hidden="true" /></span>
                <span className="ov-row-main">
                  <strong>{p.Name}</strong>
                  <small>{p.Description || "No description yet"}{p.Kind === "local" ? " · Local .env" : ""}</small>
                </span>
                <span className="ov-meta"><Layers aria-hidden="true" />{p.Environments}<ChevronRight aria-hidden="true" /></span>
              </button>
            ))}
            {!loading && projects.length > shownProjects.length && (
              <p className="ov-panel-empty">+{projects.length - shownProjects.length} more — <Link href="/dashboard/projects">see all projects</Link></p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
