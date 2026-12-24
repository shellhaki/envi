import ProjectJump from "./project-jump";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Folder, Plus, Search } from "@/components/icons";
import { ExpiringKeys } from "./agents/presence";
import { Retry, Skeleton } from "./resource";
import { relativeTime } from "@/lib/utils";

// Overview: agent requests that need a person, then projects beside recent activity.

export type OverviewProject = {
  ID: string;
  Name: string;
  Description: string;
  Environments: number;
};
export type OverviewEvent = {
  action: string;
  target_type: string;
  target_id: string;
  actor: string;
  created_at: string;
};

// Undefined while loading, null when the request failed.
type Loaded<T> = T | null | undefined;
export type Totals = { counts: Loaded<{ secrets: number; keys?: number }>; plan?: Loaded<string>; hasPlan: boolean };

function Figure({ label, value, href }: { label: string; value: Loaded<string | number>; href?: string }) {
  const text = typeof value === "number" ? value.toLocaleString() : value ?? "Unavailable";
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value === undefined ? <span className="skeleton" aria-label="Loading" /> : href ? <Link href={href}>{text}</Link> : text}</dd>
    </div>
  );
}

function Figures({ counts, plan, hasPlan }: Totals) {
  return (
    <dl className="ov-figures">
      <Figure label="Secrets" value={counts && counts.secrets} />
      {/* An older server sends no key count. */}
      {(!counts || counts.keys !== undefined) && <Figure label="Keys and passwords" value={counts && counts.keys} />}
      {hasPlan && <Figure label="Plan" value={plan} href="/dashboard/billing" />}
    </dl>
  );
}

export function actionLabel(a: string) {
  const m: Record<string, string> = {
    "secret.read": "Read secrets",
    "file_key.create": "Created .env encryption key",
    "file_key.read": "Fetched .env encryption key",
    "secret.write": "Updated secrets",
    "secret.delete": "Deleted a secret",
  };
  return m[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export default function Overview({ projectError, retryProjects, auditError, retryAudit, canCreate, loading, projects, events, onNewProject, onOpenProject, totals }: {
  totals?: Totals;
  projectError?: string;
  auditError?: string;
  retryProjects?: () => void;
  retryAudit?: () => void;
  canCreate: boolean;
  loading: boolean;
  projects: OverviewProject[];
  events: OverviewEvent[] | null;
  onNewProject: () => void;
  onOpenProject: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const shownProjects = projects
    .filter((p) => p.Name.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 6);
  return (
    <div className="ov">
      <header className="ov-head">
        <h1>Overview</h1>
        {!loading && !projectError && canCreate && projects.length > 0 && (
          <button type="button" className="button accent" onClick={onNewProject}><Plus />New project</button>
        )}
      </header>

      {!loading && projectError && retryProjects ? (
        <Retry error={projectError} retry={retryProjects} />
      ) : !loading && projects.length === 0 ? (
        <div className="ov-empty">
          <Folder aria-hidden="true" />
          <strong>No projects yet</strong>
          <p>{canCreate ? "Create a project to hold your first secrets." : "Ask your administrator for access to a project."}</p>
          {canCreate && <button type="button" className="button accent" onClick={onNewProject}><Plus aria-hidden="true" />New project</button>}
        </div>
      ) : (
        <>
          {totals && <Figures {...totals} />}
          <ExpiringKeys />
          <div className="ov-grid">
            <section className="ov-panel" aria-label="Projects">
              <div className="ov-panel-head">
                <h2>Projects</h2>
                <Link href="/dashboard/projects">All projects<ArrowRight aria-hidden="true" /></Link>
              </div>
              {projects.length > 5 && (
                <label className="panel-search ov-search">
                  <Search aria-hidden="true" />
                  <input type="search" aria-label="Find a project" placeholder="Find a project" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
              )}
              {search && !shownProjects.length && <p className="ov-panel-empty">No matching projects</p>}
              {loading ? <Skeleton rows={4} /> : shownProjects.map((p) => (
                <div className="jump-row" key={p.ID}>
                  <button type="button" className="ov-row" onClick={() => onOpenProject(p.ID)}>
                    <span className="ov-row-main">
                      <strong>{p.Name}</strong>
                      {p.Description && <small>{p.Description}</small>}
                    </span>
                  </button>
                  <ProjectJump id={p.ID} name={p.Name} count={p.Environments} />
                </div>
              ))}
            </section>
            <section className="ov-panel" aria-label="Recent activity">
              <div className="ov-panel-head">
                <h2>Recent activity</h2>
                <Link href="/dashboard/audit">Audit log<ArrowRight aria-hidden="true" /></Link>
              </div>
              {auditError && retryAudit ? <Retry error={auditError} retry={retryAudit} />
                : events === null ? <Skeleton rows={5} />
                : !events.length ? <p className="ov-panel-empty">Reads and changes appear here.</p>
                : events.slice(0, 6).map((x, i) => (
                  <div className="ov-row ov-feed-row" key={i}>
                    <span className="ov-row-main">
                      <strong>{actionLabel(x.action)}</strong>
                      <small>{x.actor || "Service token"}</small>
                    </span>
                    <time className="ov-when" dateTime={x.created_at} title={new Date(x.created_at).toLocaleString()}>{relativeTime(x.created_at)}</time>
                  </div>
                ))}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
