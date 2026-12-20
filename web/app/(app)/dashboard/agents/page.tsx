"use client";
import RefreshButton from "@/components/refresh-button";
import { useEffect, useState } from "react";
import Toast from "@/components/toast";
import Select from "@/components/select";
import Link from "next/link";
import {
  Folder,
  ArrowRight,
  KeyRound,
  UserCog,
  Layers,
} from "@/components/icons";
import styles from "./agents.module.css";

type Item = { id: string; name: string; org_id: string };
type Agent = Item & {
  state: string;
  expires_at: string;
  last_used_at: string | null;
};
type Grant = {
  id: string;
  agent_id: string;
  role_id: string;
  environment_id: string;
  secret_name: string;
  repository: string;
  approval: boolean;
};
type Dashboard = {
  projects: Item[];
  connections: {
    id: string;
    project_id: string;
    agent_id: string;
    production: boolean;
    create_env: boolean;
    runtime: boolean;
    missing: number;
    pending_env: string | null;
  }[];
  endpoints: string[];
  orgs: Item[];
  agents: Agent[];
  roles: (Item & { permissions: string[] })[];
  environments: (Item & { project: string; is_production: boolean })[];
  grants: Grant[];
  permissions: string[];
  requests: {
    id: string;
    agent_id: string;
    action: string;
    reason: string;
    expires_at: string;
  }[];
  events: {
    id: string;
    agent_id: string;
    action: string;
    target: string;
    created_at: string;
  }[];
};
const endpoint = "/api/envi/agents";
const config = JSON.stringify(
  { mcpServers: { envi: { command: "envi", args: ["mcp"] } } },
  null,
  2,
);
async function load(): Promise<Dashboard> {
  const res = await fetch(endpoint, { cache: "no-store" });
  if (!res.ok)
    throw Error("Could not load agents. Check your session and try again.");
  return res.json();
}

export default function Agents() {
  const [data, setData] = useState<Dashboard>();
  const [project, setProject] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [selected, select] = useState("");
  const [editing, setEditing] = useState("");
  const [role, setRole] = useState("");
  const [env, setEnv] = useState("");
  const [error, setError] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  // Ignore older responses if a refresh overlaps a save or tab change.
  const [beginRequest] = useState(() => {
    let latest = 0;
    return () => {
      const id = ++latest;
      return () => latest === id;
    };
  });
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      const current = beginRequest();
      load()
        .then((d) => {
          if (current()) setData(d);
        })
        .catch((e) => {
          if (current()) setError(e.message);
        });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      beginRequest();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [beginRequest]);
  async function refreshAgents() {
    const current = beginRequest();
    setRefreshing(true);
    setError("");
    try {
      const next = await load();
      if (current()) setData(next);
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }
  const org = workspace || data?.orgs[0]?.id;
  const agents = data?.agents.filter((a) => a.org_id === org) ?? [];
  const agent = agents.find((a) => a.id === selected) ?? agents[0];
  const roles = data?.roles.filter((r) => r.org_id === org) ?? [];
  const environments = data?.environments.filter((e) => e.org_id === org) ?? [];
  const editingRole = roles.find((r) => r.id === editing);
  const permissions = roles.find((r) => r.id === role)?.permissions ?? [];
  const links = data?.connections.filter((l) => l.agent_id === agent?.id) ?? [];
  const pendingLink =
    links.find((l) => l.missing) ??
    links.find((l) => l.pending_env) ??
    links[0];
  const secretsLink = (link?: Dashboard["connections"][number]) =>
    link
      ? "/dashboard/secrets?project=" +
        link.project_id +
        (link.pending_env ? "&environment=" + link.pending_env : "")
      : "/dashboard/secrets";
  const projects =
    data?.projects.filter(
      (p) => p.org_id === org && !links.some((l) => l.project_id === p.id),
    ) ?? [];
  const projectId = projects.find((p) => p.id === project)?.id ?? "";
  const grants = data?.grants.filter((g) => g.agent_id === agent?.id) ?? [];
  const pending =
    data?.requests.filter((r) => agents.some((a) => a.id === r.agent_id)) ?? [];
  async function send(action: string, body: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org, agent: agent?.id, action, ...body }),
      });
      const result = await res.json();
      if (!res.ok) throw Error(result.error || "Request refused");
      if (result.key) {
        setKey(result.key);
        setProject("");
        setEnv("");
        setRole("");
        select(result.id);
      }
      if (action === "connect") setProject("");
      if (action === "role") {
        setRole(result.id);
        setEditing("");
      }
      if (action === "remove_role") {
        setRole("");
        setEditing("");
      }
      setNotice(
        (
          {
            connect: "Project connected",
            disconnect: "Project disconnected",
            role: "Role saved",
            approve: "Request approved",
            deny: "Request denied",
            grant: "Access updated",
            ungrant: "Access removed",
            suspend: "Agent suspended",
            resume: "Agent resumed",
            revoke: "Agent revoked",
            remove_role: "Role removed",
          } as Record<string, string>
        )[action] ?? "",
      );
      await refreshAgents();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check the result before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main id="main-content" className={styles.page}>
      <header>
        <div>
          <h1>Agents</h1>
          <p>
            Connect a project, let your agent set up environments, then fill
            missing values in Secrets.
          </p>
        </div>
        {data && data.orgs.length > 1 && (
          <Select
            ariaLabel="Workspace"
            disabled={busy}
            value={org}
            options={data.orgs.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(value) => {
              setWorkspace(value);
              select("");
              setRole("");
              setEnv("");
              setKey("");
              setProject("");
              setEditing("");
            }}
          />
        )}
        <RefreshButton onClick={refreshAgents} busy={refreshing} disabled={busy} />
      </header>
      {notice && (
        <Toast
          key={notice}
          kind="notice"
          message={notice}
          onClose={() => setNotice("")}
        />
      )}
      {error && <p role="alert">{error}</p>}
      {!data && !error && (
        <div
          className={styles.loading}
          role="status"
          aria-label="Loading agents"
        >
          <i />
          <i />
          <i />
        </div>
      )}
      {data && !org && (
        <p>Only workspace owners and administrators can manage agents.</p>
      )}
      {data && org && (
        <fieldset disabled={busy} aria-busy={busy}>
          {key && (
            <section role="status">
              <h2>Save this key now</h2>
              <p>
                Store it as ENVI_AGENT_KEY in your MCP client’s secret settings.
                You won’t see it again.
              </p>
              <input
                aria-label="One-time agent key"
                type="password"
                readOnly
                value={key}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="button primary"
                onClick={() =>
                  navigator.clipboard
                    .writeText(key)
                    .then(() => setNotice("Agent key copied"))
                    .catch(() =>
                      setError("Select the key and copy it manually."),
                    )
                }
              >
                Copy key
              </button>
              <button className="button secondary" onClick={() => setKey("")}>
                Done
              </button>
            </section>
          )}
          {pending.length > 0 && (
            <section>
              <h2>Pending approvals</h2>
              {pending.map((r) => (
                <article key={r.id}>
                  <div>
                    <strong>
                      {agents.find((a) => a.id === r.agent_id)?.name} ·{" "}
                      {r.action}
                    </strong>
                    <p>
                      {r.reason} · expires{" "}
                      {new Date(r.expires_at).toLocaleString()}
                    </p>
                    {r.action === "access" && (
                      <p>
                        Assign the grant below before marking this request
                        approved.
                      </p>
                    )}
                  </div>
                  {["approve", "deny"].map((a) => (
                    <button
                      key={a}
                      className="button secondary"
                      onClick={() =>
                        send(a, { agent: r.agent_id, request: r.id })
                      }
                    >
                      {a}
                    </button>
                  ))}
                </article>
              ))}
            </section>
          )}
          <div className={styles.grid}>
            <details open={!agent}>
              <summary>
                <UserCog /> New agent
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  send("create", {
                    name: f.get("name"),
                    days: Number(f.get("days")),
                  });
                }}
              >
                <label>
                  Name
                  <input
                    required
                    maxLength={80}
                    name="name"
                    placeholder="Build assistant"
                  />
                </label>
                <label>
                  Key lifetime in days
                  <input
                    required
                    name="days"
                    type="number"
                    min="1"
                    max="365"
                    defaultValue="30"
                  />
                </label>
                <button disabled={!!key} className="button primary">
                  Create agent
                </button>
              </form>
            </details>
            <details>
              <summary>
                <Layers /> Manage roles
              </summary>
              <Select
                ariaLabel="Manage role"
                value={editingRole?.id ?? ""}
                onChange={setEditing}
                options={[
                  { value: "", label: "New role" },
                  ...roles.map((r) => ({ value: r.id, label: r.name })),
                ]}
              />
              <form
                key={editingRole?.id ?? "new"}
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  send("role", {
                    role: editingRole?.id,
                    name: f.get("name"),
                    permissions: f.getAll("permission"),
                  });
                }}
              >
                <label>
                  Role name
                  <input
                    required
                    name="name"
                    maxLength={80}
                    defaultValue={editingRole?.name}
                    placeholder="Workflow monitor"
                  />
                </label>
                <div className={styles.checks}>
                  {data.permissions.map((p) => (
                    <label key={p}>
                      <input
                        type="checkbox"
                        name="permission"
                        defaultChecked={editingRole?.permissions.includes(p)}
                        value={p}
                      />
                      {p}
                    </label>
                  ))}
                </div>
                <p>Use checks a service status. Read reveals the raw secret.</p>
                <button className="button secondary">Save role</button>
                {editingRole && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() =>
                      send("remove_role", { role: editingRole.id })
                    }
                  >
                    Delete unused role
                  </button>
                )}
              </form>
            </details>
          </div>
          {agent && (
            <>
              <section>
                <header>
                  <Select
                    ariaLabel="Agent"
                    value={agent.id}
                    options={agents.map((a) => ({
                      value: a.id,
                      label: a.name + " · " + a.state,
                    }))}
                    onChange={(value) => {
                      select(value);
                      setKey("");
                      setProject("");
                      setEnv("");
                      setRole("");
                    }}
                  />
                  <p>
                    Expires {new Date(agent.expires_at).toLocaleDateString()} ·
                    Last used{" "}
                    {agent.last_used_at
                      ? new Date(agent.last_used_at).toLocaleString()
                      : "never"}
                  </p>
                  {agent.state !== "revoked" &&
                    [
                      agent.state === "active" ? "suspend" : "resume",
                      "rotate",
                      "revoke",
                    ].map((a) => (
                      <button
                        disabled={!!key && a === "rotate"}
                        key={a}
                        className="button secondary"
                        onClick={() => {
                          if (
                            confirm(
                              a === "rotate"
                                ? "Replace this key for 30 days and remove all connections, requests and grants? Reassign access after rotation."
                                : a + " " + agent.name + "?",
                            )
                          ) {
                            setKey("");
                            send(a);
                          }
                        }}
                      >
                        {a}
                      </button>
                    ))}
                </header>
                <div className={styles.flow}>
                  <div>
                    <small>01 / IDENTITY</small>
                    <strong>{agent.name}</strong>
                    <span>{agent.state}</span>
                  </div>
                  <ArrowRight />
                  <div>
                    <small>02 / CONNECTIONS</small>
                    <strong>
                      {links.length} project{links.length === 1 ? "" : "s"}
                    </strong>
                    <span>Scoped access</span>
                  </div>
                  <ArrowRight />
                  <div>
                    <small>03 / SECRETS</small>
                    <strong>
                      {links.reduce((n, l) => n + l.missing, 0)} missing
                    </strong>
                    <Link href={secretsLink(pendingLink)}>Open Secrets →</Link>
                  </div>
                </div>
                <h2>Project connections</h2>
                {!links.length && (
                  <p>
                    Choose a project to let this agent request secret names.
                    Values stay private.
                  </p>
                )}
                {links.map((l) => (
                  <article key={l.id}>
                    <div>
                      <strong>
                        <Folder />{" "}
                        {data.projects.find((p) => p.id === l.project_id)?.name}
                      </strong>
                      <p>
                        {l.production
                          ? "Includes production"
                          : "Non-production"}{" "}
                        ·{" "}
                        {l.create_env
                          ? "Create environments"
                          : "Existing environments"}{" "}
                        · {l.runtime ? "Tasks allowed" : "Setup only"}
                      </p>
                    </div>
                    <Link className="badge" href={secretsLink(l)}>
                      {l.missing} missing →
                    </Link>
                    <button
                      className="button secondary"
                      onClick={() => {
                        if (
                          confirm(
                            "Remove this connection and its requests? Saved secrets stay in the project.",
                          )
                        )
                          send("disconnect", { connection: l.id });
                      }}
                    >
                      Disconnect
                    </button>
                  </article>
                ))}
                {agent.state !== "revoked" && projects.length > 0 && (
                  <form
                    key={agent.id}
                    className={styles.connect}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      send("connect", {
                        project: f.get("project"),
                        create_env: f.has("create_env"),
                        production: f.has("production"),
                        runtime: f.has("runtime"),
                      });
                    }}
                  >
                    <div className={styles.picker}>
                      <span>Project</span>
                      <Select
                        ariaLabel="Project"
                        name="project"
                        value={projectId}
                        onChange={setProject}
                        placeholder="Choose a project"
                        options={projects.map((p) => ({
                          value: p.id,
                          label: p.name,
                        }))}
                      />
                    </div>
                    <div className={styles.checks}>
                      <label>
                        <input
                          type="checkbox"
                          name="create_env"
                          defaultChecked
                        />
                        Create environments
                      </label>
                      <label>
                        <input type="checkbox" name="production" />
                        Include production
                      </label>
                      <label>
                        <input type="checkbox" name="runtime" />
                        Allow approved tasks
                      </label>
                    </div>
                    <p>
                      Approve each runtime value in Secrets. Code in a task can
                      read the values you approve.
                    </p>
                    <button disabled={!projectId} className="button accent">
                      Connect project
                    </button>
                  </form>
                )}
                {!data.projects.some((p) => p.org_id === org) && (
                  <Link href="/dashboard/projects">
                    Create a cloud project →
                  </Link>
                )}
              </section>
              <details>
                <summary>
                  <KeyRound /> Advanced · individual secret grants (
                  {grants.length})
                </summary>
                {!grants.length && <p>No secrets assigned.</p>}
                {grants.map((g) => {
                  const e = environments.find((v) => v.id === g.environment_id);
                  return (
                    <article key={g.id}>
                      <div>
                        <strong>
                          {e?.project} / {e?.name} / {g.secret_name}
                        </strong>
                        <p>
                          {roles.find((r) => r.id === g.role_id)?.name} ·{" "}
                          {g.repository} {g.approval ? "Approval required" : ""}
                        </p>
                      </div>
                      <button
                        className="button secondary"
                        onClick={() => send("ungrant", { grant: g.id })}
                      >
                        Remove
                      </button>
                    </article>
                  );
                })}
                {agent.state !== "revoked" && (
                  <form
                    key={agent.id}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      send("grant", {
                        role,
                        env,
                        secret: f.get("secret"),
                        repository: f.get("repository") || "",
                        production: f.has("production"),
                        reveal: f.has("reveal"),
                        approval: f.has("approval"),
                      });
                    }}
                  >
                    <div className={styles.grid}>
                      <div className={styles.picker}>
                        <span>Environment</span>
                        <Select
                          ariaLabel="Environment"
                          value={env}
                          onChange={setEnv}
                          placeholder="Choose environment"
                          options={environments.map((e) => ({
                            value: e.id,
                            label:
                              e.project +
                              " / " +
                              e.name +
                              (e.is_production ? " (production)" : ""),
                          }))}
                        />
                      </div>
                      <div className={styles.picker}>
                        <span>Role</span>
                        <Select
                          ariaLabel="Role"
                          value={role}
                          onChange={setRole}
                          placeholder="Choose role"
                          options={roles.map((r) => ({
                            value: r.id,
                            label: r.name,
                          }))}
                        />
                      </div>
                    </div>
                    <label>
                      Secret name
                      <input
                        name="secret"
                        required
                        placeholder="GITHUB_TOKEN"
                      />
                    </label>
                    {permissions.includes("use") && (
                      <label>
                        GitHub owner/repository or approved endpoint
                        <input
                          list="approved-endpoints"
                          name="repository"
                          required
                          placeholder="owner/repository"
                        />
                        <datalist id="approved-endpoints">
                          {data.endpoints.map((url) => (
                            <option key={url} value={url} />
                          ))}
                        </datalist>
                      </label>
                    )}
                    <p>{permissions.join(" · ")}</p>
                    {permissions.includes("read") && (
                      <label>
                        <input
                          type="checkbox"
                          key={role}
                          name="reveal"
                          required
                        />
                        Allow this agent to retain the raw secret
                      </label>
                    )}
                    {environments.find((e) => e.id === env)?.is_production && (
                      <label>
                        <input
                          type="checkbox"
                          key={env}
                          name="production"
                          required
                        />
                        Confirm production access
                      </label>
                    )}
                    <label>
                      <input type="checkbox" name="approval" />
                      Require approval before each use, read, write or deletion.
                    </label>
                    <button disabled={!env || !role} className="button primary">
                      Assign or replace grant
                    </button>
                  </form>
                )}
              </details>
            </>
          )}
          <details>
            <summary>
              <Layers /> MCP setup
            </summary>
            <p>
              Install the Envi CLI. Set ENVI_AGENT_KEY in the client
              environment. For self-hosting, set ENVI_API_URL too.
            </p>
            <pre>{config}</pre>
            <p>
              Set ENVI_AGENT_TASKS in the trusted client environment to allow
              named local commands. Start MCP in your project directory.
            </p>
            <pre>
              {JSON.stringify(
                {
                  dev: ["npm", "run", "dev"],
                  deploy: ["npm", "run", "deploy"],
                },
                null,
                2,
              )}
            </pre>
          </details>
          {agent && (
            <section>
              <h2>Recent activity · {agent.name}</h2>
              {data.events
                .filter((e) => e.agent_id === agent.id)
                .map((e) => (
                  <article key={e.id}>
                    <strong>{e.action}</strong>
                    <span>
                      {environments.find((env) => env.id === e.target)?.name ??
                        data.projects.find((p) => p.id === e.target)?.name ??
                        e.target}
                    </span>
                    <time>{new Date(e.created_at).toLocaleString()}</time>
                  </article>
                ))}
            </section>
          )}
        </fieldset>
      )}
    </main>
  );
}
