import { useEffect, useState } from "react";
import { useConfirmation } from "@/components/confirmation";
import { relativeTime } from "@/lib/utils";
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
      {pending.map((r, index) => {
        const deploy = r.action === "deploy";
        const env = data.environments.find(e => e.id === r.environment_id);
        const destination = env ? env.project + " / " + env.name + (env.is_production ? " (production)" : "") : "";
        const summary = r.capability ? [destination, r.capability, r.resource].filter(Boolean).join(", ") : "";
        const expired = Date.parse(r.expires_at) <= now;
        const allow = deploy ? "Queue redeploy" : "Acknowledge request";
        const consequence = deploy
          ? "Vercel will sync current secrets and redeploy the latest eligible deployment for this target. This cannot be undone here."
          : "Acknowledging this request does not change permissions. Edit access separately.";
        return (
          <div key={r.id} className={styles.request}>
            <header>
              <strong>
                {expired ? "Request expired" : "Waiting for approval"}
              </strong>
              <time dateTime={r.expires_at}>Expires {new Date(r.expires_at).toLocaleString()}</time>
            </header>
            <div>
              <h3>
                {deploy ? "Redeploy on Vercel for " + agent.name + "?" : "Review access for " + agent.name}
              </h3>
              {summary && <strong className={env?.is_production ? "risk" : ""}>{summary}</strong>}
              <p>{consequence}</p>
              <p>{r.reason}</p>
              <div className="studio-actions">
                <button
                  className={index ? "button secondary" : "button primary"}
                  disabled={blocked || expired || agent.access_status !== "active" || (!!r.capability && !env)}
                  onClick={async () => {
                    if (
                      await ask({
                        title: allow + " for " + agent.name + "?",
                        description: (summary || r.reason) + ". " + consequence,
                        action: allow,
                        tone: "warning",
                      })
                    )
                      await send("approve", { request: r.id, agent: agent.id });
                  }}
                >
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
                  Deny
                </button>
              </div>
            </div>
          </div>
        );
      })}
      <h3 className={styles.recent}>Recent activity</h3>
      {!events.length && (
        <p>No activity yet. Connect a project, then follow MCP setup.</p>
      )}
      {events.map((e) => {
        const target =
          data.requests.find((r) => r.id === e.target && r.agent_id === agent.id)?.reason ||
          data.environments.find((v) => v.id === e.target)?.name ||
          data.projects.find((p) => p.id === e.target)?.name ||
          (e.action.startsWith("reported_") ? (data.environments.find(env => env.id === e.target.split("/")[0])?.name ?? "Environment") + ", " + e.target.split("/").slice(1,-1).join("/") + ", " + e.target.split("/").at(-1)?.slice(0,8) :
          e.action.startsWith("session_") ? e.target.slice(0,8) : e.target);
        return (
          <div className={styles.event} key={e.id}>
            <div>
              <strong>{e.actor_id ? "Workspace admin" : agent.name}</strong>{" "}
              {e.action === "create" && e.actor_id
                ? "created this agent"
                : descriptions[e.action] || e.action.replaceAll("_", " ")}
              {target && target !== "identity" && <> <small>{target}</small></>}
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
