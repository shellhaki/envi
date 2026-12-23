import Link from "next/link";
import { ArrowUpRight, Clock3, KeyRound, ShieldQuestion } from "lucide-react";
import { relativeTime } from "@/lib/utils";
import { Retry, Skeleton, useResource } from "../resource";
import { load, type Agent, type Dashboard } from "./model";

export function AgentMark({ id, size = 24 }: { id: string; size?: 16 | 24 | 40 | 64 }) {
  // Mirrored pixels form a stable silhouette, even after a rename.
  let seed = 2166136261;
  for (const char of id) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return (
    <svg className="agent-mark" width={size} height={size} viewBox="0 0 30 30" aria-hidden="true">
      {Array.from({ length: 25 }, (_, i) => {
        const x = i % 5,
          y = Math.floor(i / 5);
        const lit = (seed >>> (3 * y + Math.min(x, 4 - x))) & 1;
        return (
          <circle
            key={i}
            cx={3 + x * 6}
            cy={3 + y * 6}
            r={lit ? 2.4 : 1.3}
            fill="currentColor"
            opacity={lit ? 1 : 0.25}
          />
        );
      })}
    </svg>
  );
}
export function deadline(a: Agent) {
  return (
    a.expires_at && a.access_status === "active" && Date.parse(a.expires_at) - Date.now() < 14 * 86400000
  );
}

export function agentUrl(agent: string, project?: string) {
  const query = new URLSearchParams({ agent });
  if (project) query.set("project", project);
  else query.set("scope", "workspace");
  return "/dashboard/agents?" + query;
}

export function Attention() {
  const { data, error, retry } = useResource(load);
  if (error) return <Retry error={error} retry={retry} />;
  if (!data) return <Skeleton rows={3} />;
  if (!data.orgs.length)
    return <p className="ov-panel-empty">Only workspace administrators can review agent requests.</p>;
  const items = data.agents.flatMap((a) => {
    const name = (
      <>
        <AgentMark id={a.id} />
        {a.name}
      </>
    );
    return [
      ...data.requests
        .filter((r) => r.agent_id === a.id)
        .map((r) => (
          <Link
            key={r.id}
            className="review-line"
            href={agentUrl(a.id, scopeFor(data, r)?.env.project_id) + "&request=" + encodeURIComponent(r.id)}
          >
            <ShieldQuestion />
            <span>
              <b>
                {name} requested {r.action}
              </b>
              <small>{r.reason}</small>
            </span>
            <span>
              Review <ArrowUpRight />
            </span>
          </Link>
        )),
      ...data.connections
        .filter((c) => c.agent_id === a.id && c.missing > 0)
        .map((c) => (
          <Link
            key={c.id}
            className="review-line"
            href={
              "/dashboard/secrets?requests=1&project=" +
              c.project_id +
              (c.pending_env ? "&environment=" + c.pending_env : "")
            }
          >
            <KeyRound />
            <span>
              <b>
                {c.missing} required {c.missing === 1 ? "value" : "values"} missing
              </b>
              <small>
                {data.projects.find((p) => p.id === c.project_id)?.name} · {a.name}
              </small>
            </span>
            <span>
              Fill values <ArrowUpRight />
            </span>
          </Link>
        )),
      ...(deadline(a) && a.expires_at
        ? [
            <Link key={a.id} className="review-line" href={agentUrl(a.id, data.connections.find(c => c.agent_id === a.id)?.project_id)}>
              <Clock3 />
              <span>
                <b>{name}</b>
                <small>Key expires {new Date(a.expires_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</small>
              </span>
              <span>
                Manage <ArrowUpRight />
              </span>
            </Link>,
          ]
        : []),
    ];
  });
  return items.length ? (
    <div className="attention-list">{items}</div>
  ) : (
    <p className="ov-panel-empty">
      No pending agent requests, missing required values or upcoming key deadlines.
    </p>
  );
}

export function AccessMatrix({ project }: { project: string }) {
  const { data, error, retry } = useResource(load);
  if (error) return <Retry error={error} retry={retry} />;
  if (!data) return <Skeleton rows={2} />;
  if (!data.projects.some((p) => p.id === project)) return <p className="ov-panel-empty">Agent access is unavailable for this project.</p>;
  const links = data.connections.filter((c) => c.project_id === project);
  return (
    <section className="ov-panel matrix">
      <div className="ov-panel-head">
        <h2>Agent access</h2>
      </div>
      {!links.length && <p className="ov-panel-empty">No agent connections for this project.</p>}
      {links.map((c) => {
        const a = data.agents.find((a) => a.id === c.agent_id);
        if (!a) return null;
        return (
          <Link className="matrix-row" key={c.id} href={agentUrl(a.id, project) + "&view=access"}>
            <b>
              <AgentMark id={a.id} />
              {a.name}
            </b>
            <span>
              {a.access_status}
              <small>{a.last_used_at ? relativeTime(a.last_used_at) : "Never used"}</small>
            </span>
            <span className={c.production ? "risk" : ""}>
              {c.production ? "Includes production" : "Non-production"}
              <small>{c.create_env ? "Can create environments" : "Existing environments"}</small>
            </span>
            <span>
              {c.runtime ? "Tasks allowed" : "Setup only"}
              <small>
                {a.expires_at ? "Expires " + new Date(a.expires_at).toLocaleDateString() : "No expiry"}
              </small>
            </span>
          </Link>
        );
      })}
    </section>
  );
}

export function scopeFor(data: Dashboard, request: Dashboard["requests"][number]) {
  const grant = data.grants.find((g) => g.id === request.grant_id && g.agent_id === request.agent_id);
  const env = data.environments.find((e) => e.id === grant?.environment_id);
  if (!grant || !env) return null;
  return { grant, env };
}
