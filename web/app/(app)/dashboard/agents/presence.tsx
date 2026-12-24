import Link from "next/link";
import { ArrowUpRight, Clock3 } from "lucide-react";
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

export function agentUrl(agent: string) {
  return "/dashboard/agents?agent=" + encodeURIComponent(agent);
}

// Agent keys about to expire. Everything an agent asks for is in the bell instead.
export function ExpiringKeys() {
  const { data } = useResource(load);
  const agents = data?.agents.filter(deadline) ?? [];
  if (!agents.length) return null;
  return (
    <section className="ov-panel" aria-label="Expiring agent keys">
      <div className="ov-panel-head"><h2>Expiring agent keys</h2></div>
      <div className="attention-list">
        {agents.map((a) => (
          <Link key={a.id} className="review-line" href={agentUrl(a.id)}>
            <Clock3 />
            <span>
              <b><AgentMark id={a.id} />{a.name}</b>
              <small>Expires {new Date(a.expires_at!).toLocaleString()}</small>
            </span>
            <span>
              Manage <ArrowUpRight />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function AccessMatrix({ project }: { project: string }) {
  const { data, error, retry } = useResource(load);
  if (error) return <Retry error={error} retry={retry} />;
  if (!data) return <Skeleton rows={2} />;
  if (!data.projects.some((p) => p.id === project)) return null;
  const projectAgents = "/dashboard/agents?scope=project&project=" + encodeURIComponent(project);
  const links = data.connections.filter((c) => c.project_id === project);
  return (
    <section className="ov-panel matrix">
      <div className="ov-panel-head">
        <h2>Agent access</h2>
        <Link href={projectAgents}>
          Manage agents
        </Link>
      </div>
      {!links.length && <p className="ov-panel-empty">No agent connections for this project.</p>}
      {links.map((c) => {
        const a = data.agents.find((a) => a.id === c.agent_id);
        if (!a) return null;
        return (
          <Link className="matrix-row" key={c.id} href={projectAgents + "&agent=" + encodeURIComponent(a.id) + "&view=access"}>
            <span className="matrix-identity">
              <AgentMark id={a.id} />
              <span>
                <b>{a.name}</b>
                {a.access_status !== "active" && <small className="matrix-status">{a.access_status}</small>}
              </span>
            </span>
            <span className={c.production ? "risk" : ""}>
              {c.production ? "Includes production" : "Non-production"}
              {c.create_env && <small>Can create environments</small>}
            </span>
            <span>
              {c.runtime ? "Tasks allowed" : "Setup only"}
              {a.expires_at && <small>Expires {new Date(a.expires_at).toLocaleDateString()}</small>}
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
