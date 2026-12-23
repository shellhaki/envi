import ProjectJump from "./project-jump";
import { useState } from "react";
import { Retry, Skeleton } from "./resource";
import { ArrowRight, ChevronRight, Eye, Folder, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { Attention } from "./agents/presence";
import { Blocks, KeyRound, Clock3, Box, Search } from "lucide-react";
import { relativeTime } from "@/lib/utils";

// Overview (Vercel-style layout in Envi tokens): a big greeting, a ruled stat
// row, then recent activity beside a compact project list. Hairlines and
// type hierarchy do the work; ember is reserved for the primary action.

export type OverviewProject = {
  ID: string;
  Name: string;
  Description: string;
  Kind?: string;
  HasFileKey?: boolean;
  Environments: number;
};
export type OverviewEvent = {
  action: string;
  target_type: string;
  target_id: string;
  actor: string;
  created_at: string;
};

function actionLabel(a: string) {
  const m: Record<string, string> = {
    "secret.read": "Read secrets",
    "file_key.create": "Created .env encryption key",
    "file_key.read": "Fetched .env encryption key",
    "secret.write": "Updated secrets",
    "secret.delete": "Deleted a secret",
  };
  return m[a] || a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function StatDate({ iso }: { iso: string }) {
  const d = new Date(iso);
  const label = Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  return <span title={Number.isNaN(d.getTime()) ? undefined : d.toLocaleString()}>{label}</span>;
}

export default function Overview({
  projectError,
  retryProjects,
  countError,
  retryCount,
  auditError,
  retryAudit,
  name,
  canCreate,
  loading,
  projects,
  secretCount,
  events,
  onNewProject,
  onOpenProject,
}: {
  projectError?: string;
  countError?: string;
  auditError?: string;
  retryProjects?: () => void;
  retryCount?: () => void;
  retryAudit?: () => void;
  name: string;
  canCreate: boolean;
  loading: boolean;
  projects: OverviewProject[];
  secretCount: number | null;
  events: OverviewEvent[] | null;
  onNewProject: () => void;
  onOpenProject: (id: string) => void;
}) {
  const lastActive = events?.[0]?.created_at ?? null;
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const filtered = (events ?? []).filter(
    (event) =>
      filter === "All" ||
      (filter === "Reads"
        ? event.action === "secret.read"
        : ["secret.write", "secret.delete"].includes(event.action)),
  );
  const shownEvents = filtered.slice(0, 5);
  const shownProjects = projects
    .filter((p) => p.Name.toLowerCase().includes(search.trim().toLowerCase()))
    .slice(0, 6);
  return (
    <div className="ov">
      <header className="ov-head">
        <div>
          <h1>Overview</h1>
          <p className="dashboard-sub">Welcome back, {name}</p>
        </div>
        {!loading && !projectError && projects.length > 0 && (
          <div className="studio-actions">
            <Link className="button ghost" href="/dashboard/integrations">
              <Blocks />
              Connect integration
            </Link>
            {canCreate && projects.length > 0 && (
              <button type="button" className="button accent" onClick={onNewProject}>
                <Plus />
                New project
              </button>
            )}
          </div>
        )}
      </header>

      <div className="studio-stats">
        <dl className="ov-stats">
          <div>
            <dt>
              <Box />
              Total projects
            </dt>
            <dd>{loading ? <Skeleton /> : projectError ? "—" : projects.length}</dd>
          </div>
          <div>
            <dt>
              <Layers />
              Environments
            </dt>
            <dd>
              {loading ? (
                <Skeleton />
              ) : projectError ? (
                "—"
              ) : (
                projects.reduce((sum, p) => sum + p.Environments, 0)
              )}
            </dd>
          </div>
          <div>
            <dt>
              <KeyRound />
              Secrets
            </dt>
            <dd>{projectError || countError ? "—" : (secretCount ?? <Skeleton />)}</dd>
            {countError && retryCount ? (
              <Retry error={countError} retry={retryCount} />
            ) : (
              <small>Across cloud projects</small>
            )}
          </div>
          <div>
            <dt>
              <Clock3 />
              Last active
            </dt>
            <dd className="ov-stat-date">
              {!events && !auditError ? <Skeleton /> : lastActive ? relativeTime(lastActive) : "—"}
            </dd>
            {lastActive && (
              <small>
                <StatDate iso={lastActive} />
              </small>
            )}
          </div>
        </dl>
      </div>

      {!loading && projectError && retryProjects ? (
        <Retry error={projectError} retry={retryProjects} />
      ) : !loading && projects.length === 0 ? (
        <div className="ov-empty">
          <Folder aria-hidden="true" />
          <strong>No projects yet</strong>
          <p>
            {canCreate
              ? "Create a project to hold your first secrets."
              : "Ask your administrator for access to a project."}
          </p>
          {canCreate && (
            <button type="button" className="button accent" onClick={onNewProject}>
              <Plus aria-hidden="true" />
              New project
            </button>
          )}
        </div>
      ) : (
        <div className="ov-grid">
          <section className="ov-panel">
            <div className="ov-panel-head">
              <h2>Needs attention</h2>
            </div>
            <Attention />
          </section>
          <section className="ov-panel activity-explorer">
            <div className="ov-panel-head">
              <h2>Workspace activity</h2>
              <div className="event-filter" role="group" aria-label="Filter activity">
                {["All", "Reads", "Changes"].map((label) => (
                  <button key={label} aria-pressed={label === filter} onClick={() => setFilter(label)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {auditError && retryAudit ? (
              <Retry error={auditError} retry={retryAudit} />
            ) : !events ? (
              <Skeleton rows={4} />
            ) : !events.length ? (
              <p className="ov-panel-empty">Activity appears here after your first audit event.</p>
            ) : (
              <ActivityChart events={events} filtered={filtered} />
            )}
          </section>
          <section className="ov-panel" aria-label="Projects">
            <div className="ov-panel-head">
              <h2>Projects</h2>
              <Link href="/dashboard/projects">
                All projects
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
            {projects.length > 5 && (
              <label className="find-project">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="Find a project"
                  placeholder="Find a project…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            )}
            {search && !shownProjects.length && <p className="ov-panel-empty">No matching projects</p>}
            {loading ? (
              <Skeleton rows={4} />
            ) : (
              shownProjects.map((p) => (
                <div className="jump-row" key={p.ID}><button type="button" className="ov-row" onClick={() => onOpenProject(p.ID)}>
                  <span className="ov-ico">
                    <Folder aria-hidden="true" />
                  </span>
                  <span className="ov-row-main">
                    <strong>{p.Name}</strong>
                    <small>
                      {p.Description || "Project"}
                      {p.HasFileKey ? " · Encrypted .env key" : ""}
                    </small>
                  </span>
                  <ChevronRight size={15} aria-hidden="true"/>
                </button>
                {<ProjectJump id={p.ID} name={p.Name} count={p.Environments}/>}
              </div>
              ))
            )}
            {!loading && !search && projects.length > shownProjects.length && (
              <p className="ov-panel-empty">
                +{projects.length - shownProjects.length} more —{" "}
                <Link href="/dashboard/projects">see all projects</Link>
              </p>
            )}
          </section>{" "}
          <section className="ov-panel" aria-label="Recent activity">
            <div className="ov-panel-head">
              <h2>Recent activity{filter !== "All" ? " · " + filter : ""}</h2>
              <Link href="/dashboard/audit">
                View audit log
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>
            {auditError ? (
              <p className="ov-panel-empty">Activity unavailable</p>
            ) : events === null ? (
              <Skeleton rows={5} />
            ) : shownEvents.length ? (
              shownEvents.map((x, i) => {
                const kind = x.action.includes("delete")
                  ? "delete"
                  : x.action.includes("write")
                    ? "write"
                    : "read";
                const Icon = kind === "delete" ? Trash2 : kind === "write" ? Pencil : Eye;
                return (
                  <div className="ov-row ov-feed-row" key={i}>
                    <span className={"activity-icon " + kind}>
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="ov-row-main">
                      <strong>{actionLabel(x.action)}</strong>
                      <small>
                        {x.actor || "Service token"} · {x.target_type}
                        {x.target_id ? (
                          <>
                            {" "}
                            · <code>{x.target_id.slice(0, 8)}</code>
                          </>
                        ) : null}
                      </small>
                    </span>
                    <time
                      className="ov-when"
                      dateTime={x.created_at}
                      title={new Date(x.created_at).toLocaleString()}
                    >
                      {relativeTime(x.created_at)}
                    </time>
                  </div>
                );
              })
            ) : (
              <p className="ov-panel-empty">No matching events in recent history.</p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

// A bounded history is a sample. Never present it as a complete day of traffic.
function ActivityChart({ events, filtered }: { events: OverviewEvent[]; filtered: OverviewEvent[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const times = events.map(event => Date.parse(event.created_at)).filter(Number.isFinite);
  if (!times.length) return <p className="ov-panel-empty">Event times unavailable.</p>;
  const end = Math.max(...times);
  const start = Math.min(...times);
  const count = end === start ? 1 : Math.min(40, Math.max(1, Math.ceil(events.length / 2)));
  const bins = Array<number>(count).fill(0);
  const step = (end - start) / count || 1;
  for (const event of filtered) {
    const time = Date.parse(event.created_at);
    if (Number.isFinite(time)) bins[Math.min(count - 1, Math.floor((time - start) / step))]++;
  }
  const total = bins.reduce((sum, n) => sum + n, 0);
  const max = Math.max(1, ...bins);
  const format = (t: number) =>
    new Date(t).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const selected = hover !== null && hover < count ? hover : null;
  return (
    <figure className="audit-chart">
      <figcaption>
        <strong>{selected === null ? total : bins[selected]}</strong>{" "}
        <small>
          {selected === null
            ? total === events.length ? (total === 1 ? "recent event" : "recent events") : "of " + events.length + " recent events"
            : format(start + selected * step) + " – " + format(Math.min(end, start + (selected + 1) * step))}
        </small>
      </figcaption>
      <div className="bins" onPointerLeave={() => setHover(null)}>
        {bins.map((n, i) => (
          <span key={i} data-active={selected === i} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
            <i style={{ height: (100 * n) / max + "%" }} />
          </span>
        ))}
        <input
          type="range"
          min={0}
          max={count - 1}
          value={selected ?? 0}
          aria-label="Inspect activity interval"
          aria-valuetext={format(start + (selected ?? 0) * step) + ", " + bins[selected ?? 0] + " events"}
          onFocus={() => setHover(0)}
          onChange={(e) => setHover(Number(e.target.value))}
          onBlur={() => setHover(null)}
        />
      </div>
      <footer>
        <time>{format(start)}</time>
        <time>{format(end)}</time>
      </footer>
    </figure>
  );
}
