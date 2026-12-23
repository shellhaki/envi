import { useEffect, useState } from "react";
import { Check, ShieldQuestion, UserRound, X } from "lucide-react";
import { useConfirmation } from "@/components/confirmation";
import { relativeTime } from "@/lib/utils";
import { AgentMark, scopeFor } from "./presence";
import type { Agent, Dashboard } from "./model";
import styles from "./agents.module.css";

const descriptions: Record<string, string> = {
  request: "requested access",
  pending: "requested approval",
  approve: "approved a request",
  deny: "denied a request",
  edit_agent: "updated agent settings",
  create: "created a secret",
  connect: "connected a project",
  disconnect: "disconnected a project",
  edit_connection: "changed project permissions",
  provider_error: "encountered a service error",
  denied: "was denied access",
  read: "read a secret",
  use: "used a secret",
  rotate: "rotated the key",
  suspend: "suspended access",
  resume: "resumed access",
};

export default function Thread({
  agent,
  data,
  requestId,
  blocked,
  send,
}: {
  agent: Agent;
  data: Dashboard;
  requestId: string;
  blocked: boolean;
  send: (action: string, body: Record<string, unknown>) => Promise<boolean | undefined>;
}) {
  const ask = useConfirmation();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const ends = data.requests.map((r) => Date.parse(r.expires_at)).filter((t) => t > now);
    if (!ends.length) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(2147483647, Math.max(0, Math.min(...ends) - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [data, now]);
  const events = data.events.filter((e) => e.agent_id === agent.id);
  const pending = data.requests
    .filter((r) => r.agent_id === agent.id)
    .sort((a, b) => Number(b.id === requestId) - Number(a.id === requestId));
  return (
    <>
      <span className="sr-only" aria-live="polite">
        {agent.name}, {agent.access_status}, {pending.length} pending requests
      </span>
      {pending.map((r) => {
        const scope = scopeFor(data, r);
        const general = r.action === "access" || r.action === "capability";
        const deploy = r.action === "deploy";
        const env = data.environments.find(e => e.id === r.environment_id);
        const destination = env ? env.project + " / " + env.name + (env.is_production ? " (production)" : "") : "";
        const summary = r.capability ? [destination, r.capability, r.resource].join(" · ") : "";
        const expired = Date.parse(r.expires_at) <= now;
        const allow = deploy ? "Queue redeploy" : general ? "Acknowledge request" : r.action === "read" ? "Allow one read" : "Allow once";
        const consequence = r.action === "rotation" ? r.reason + ". This authorizes one change without returning the value." : deploy ? "Vercel will sync current secrets and redeploy the latest eligible deployment for this target. This cannot be undone here." : general
          ? "Acknowledging this request does not change permissions. Edit access separately."
          : !scope
            ? "Scope unavailable. Refresh to verify access."
            : r.action === "read"
              ? agent.name + " will receive the raw value and can retain a copy after expiry."
              : "Authorizes one " + r.action + " operation for this exact request.";
        return (
          <div key={r.id} className={styles.request}>
            <header>
              <strong>
                <ShieldQuestion /> {expired ? "Request expired" : "Waiting for approval"}
              </strong>
              <time dateTime={r.expires_at}>Expires {new Date(r.expires_at).toLocaleString()}</time>
            </header>
            <div>
              <h3>
                {deploy ? "Redeploy on Vercel for " + agent.name + "?" : general
                  ? "Review access for " + agent.name
                  : "Allow " + agent.name + " to " + r.action + " this secret?"}
              </h3>
              {summary && <strong className={env?.is_production ? "risk" : ""}>{summary}</strong>}
              <p>{consequence}</p>
              {scope ? (
                <dl className={styles.scope}>
                  <div>
                    <dt>Project</dt>
                    <dd>{scope.env.project}</dd>
                  </div>
                  <div>
                    <dt>Environment</dt>
                    <dd className={scope.env.is_production ? "risk" : ""}>{scope.env.name}</dd>
                  </div>
                  <div>
                    <dt>Secret</dt>
                    <dd>
                      <code>{scope.grant.secret_name}</code>
                    </dd>
                  </div>
                  {r.action === "use" && (
                    <div>
                      <dt>Destination</dt>
                      <dd>{scope.grant.repository}</dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p>{r.reason}</p>
              )}
              <div className="studio-actions">
                <button
                  className="button primary"
                  disabled={blocked || expired || agent.access_status !== "active" || (r.capability ? !env : !general && !scope)}
                  onClick={async () => {
                    if (
                      await ask({
                        title: allow + " for " + agent.name + "?",
                        description: (summary || r.reason) + " — " + consequence,
                        action: allow,
                        tone: "warning",
                      })
                    )
                      await send("approve", { request: r.id, agent: agent.id });
                  }}
                >
                  <Check />
                  {allow}
                </button>
                <button
                  className="button secondary"
                  disabled={blocked || expired}
                  onClick={async () => {
                    if (
                      await ask({
                        title: "Deny " + agent.name + "’s request?",
                        description: "This closes the request. The agent must request access again.",
                        action: "Deny request",
                      })
                    )
                      await send("deny", { request: r.id, agent: agent.id });
                  }}
                >
                  <X />
                  Deny
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <h3 className={styles.recent}>Recent activity</h3>
      {!events.length && (
        <p>No activity in recent history. Connect a project or open MCP setup to get started.</p>
      )}
      {events.map((e) => {
        const grant = data.grants.find((g) => g.agent_id === agent.id && g.id === e.target);
        const target =
          data.requests.find((r) => r.id === e.target && r.agent_id === agent.id)?.reason ||
          grant?.secret_name ||
          data.environments.find((v) => v.id === e.target)?.name ||
          data.projects.find((p) => p.id === e.target)?.name ||
          (e.action.startsWith("reported_") ? (data.environments.find(env => env.id === e.target.split("/")[0])?.name ?? "Environment") + " · " + e.target.split("/").slice(1,-1).join("/") + " · " + e.target.split("/").at(-1)?.slice(0,8) :
          e.action.startsWith("session_") ? e.target.slice(0,8) : e.target);
        return (
          <div className={styles.event} key={e.id}>
            <span>{e.actor_id ? <UserRound /> : <AgentMark id={agent.id} />}</span>
            <div>
              <strong>{e.actor_id ? "Workspace admin" : agent.name}</strong>{" "}
              {e.action === "create" && e.actor_id
                ? "created this agent"
                : descriptions[e.action] || e.action.replaceAll("_", " ")}
              {target && target !== "identity" && <small>{target}</small>}
            </div>
            <time dateTime={e.created_at} title={new Date(e.created_at).toLocaleString()}>
              {relativeTime(e.created_at)}
            </time>
          </div>
        );
      })}
    </>
  );
}
