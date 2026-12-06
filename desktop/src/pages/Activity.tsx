// Who read or changed what, and when, across the organization that owns the project.
import { Activity, Eye, Pencil, RefreshCw, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useChanged } from "../shared";
import { useApp } from "../app";
import { relativeTime } from "../lib/dotenv";
import { AuditEvent, envi } from "../lib/envi";
import { actionKind, actionLabel, matches } from "../lib/format";
import { Empty, Loading, PageHead, Segmented } from "../ui";
import { NoProject } from "./Secrets";

type Filter = "all" | "write" | "read" | "delete";

export function ActivityPage() {
  const app = useApp();
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const orgId = app.project?.OrgID;

  const load = useCallback(() => {
    if (!orgId) return;
    envi.activity(orgId).then(setEvents).catch((e) => { setEvents([]); app.fail(e); });
  }, [orgId, app.fail]);
  useEffect(() => { setEvents(null); load(); }, [load]);
  useChanged(load);

  const shown = useMemo(() => (events ?? []).filter((e) => (filter === "all" || actionKind(e.action) === filter)
    && matches(`${e.actor} ${actionLabel(e.action)} ${e.target_type} ${e.target_id}`, query)), [events, filter, query]);

  if (!app.project) return <NoProject />;
  return (
    <div className="page">
      <PageHead title="Activity" sub="Every read, change and delete, newest first." actions={<button className="button secondary" onClick={load}><RefreshCw />Refresh</button>} />
      <div className="content">
        <div className="toolbar">
          <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "write", label: "Changes" }, { value: "read", label: "Reads" }, { value: "delete", label: "Deletes" }]} />
          <label className="search"><Search /><input className="input" placeholder="Filter by person or name" aria-label="Filter activity" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          {events && <span className="meta">{shown.length} of {events.length}</span>}
        </div>
        {!events ? <Loading rows={8} /> : shown.length ? <section className="panel"><Timeline events={shown} /></section>
          : <Empty icon={<Activity />} title={events.length ? "Nothing matches" : "No activity yet"} text={events.length ? "Try another filter." : "Reads, changes and deletes of secrets show up here."} />}
      </div>
    </div>
  );
}

export function Timeline({ events }: { events: AuditEvent[] }) {
  return (
    <div className="timeline">
      {events.map((x, i) => {
        const kind = actionKind(x.action);
        const Icon = kind === "delete" ? Trash2 : kind === "write" ? Pencil : Eye;
        return (
          <div className="event" key={i}>
            <div className={"event-icon " + kind}><Icon /></div>
            <div className="event-body">
              <strong>{actionLabel(x.action)}</strong>
              <small>{x.actor || "Service token"} · {x.target_type}{x.target_id && <> · <code>{x.target_id.slice(0, 8)}</code></>}</small>
            </div>
            <span className="event-when" title={new Date(x.created_at).toLocaleString()}>{relativeTime(x.created_at)}</span>
          </div>
        );
      })}
    </div>
  );
}
