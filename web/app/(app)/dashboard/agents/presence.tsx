import Link from "next/link";
import { ArrowUpRight, Clock3, KeyRound, ShieldQuestion } from "lucide-react";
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

export function Attention() {
  const { data, error, retry } = useResource(load);
  if (error) return <Retry error={error} retry={retry} />;
  if (!data) return null;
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
            href={agentUrl(a.id) + "&request=" + encodeURIComponent(r.id)}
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
              "/dashboard/secrets?tools=requests&project=" +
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
                {a.name} in {data.projects.find((p) => p.id === c.project_id)?.name}
              </small>
            </span>
            <span>
              Fill values <ArrowUpRight />
            </span>
          </Link>
        )),
      ...(deadline(a) && a.expires_at
        ? [
            <Link key={a.id} className="review-line" href={agentUrl(a.id)}>
              <Clock3 />
              <span>
                <b>{name}</b>
                <small>Key expires {new Date(a.expires_at).toLocaleString()}</small>
              </span>
              <span>
                Manage <ArrowUpRight />
              </span>
            </Link>,
          ]
        : []),
    ];
  });
  if (!items.length) return null;
  return (
    <section className="ov-panel" aria-label="Needs attention">
      <div className="ov-panel-head"><h2>Needs attention</h2></div>
      <div className="attention-list">{items}</div>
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
