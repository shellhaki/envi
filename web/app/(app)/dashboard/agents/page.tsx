"use client";
import { useConfirmation } from "@/components/confirmation";
import PageLoader from "@/components/page-loader";
import RefreshButton from "@/components/refresh-button";
import { useEffect, useRef, useState } from "react";
import Toast, { useNotify } from "@/components/toast";
import Select from "@/components/select";
import Link from "next/link";
import {
  Folder,
  ArrowRight,
  KeyRound,
  UserCog,
  Clipboard,
  Pencil,
  RotateCw,
  ShieldCheck,
  Ban,
  Trash2,
  Plus,
} from "@/components/icons";
import { api } from "@/lib/api";
import { setupPrompt } from "./setup-prompt";
import styles from "./agents.module.css";
import dialogStyles from "@/components/confirmation.module.css";

type Item = { id: string; name: string; org_id: string };
type Agent = Item & {
  state: string;
  expires_at: string | null;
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
async function load(): Promise<Dashboard> {
  const res = await fetch(endpoint, { cache: "no-store" });
  if (!res.ok)
    throw Error("Could not load agents. Check your session and try again.");
  return res.json();
}

export default function Agents() {
  const [data, setData] = useState<Dashboard>();
  const [project, setProject] = useState("");
  const [addingAgent, setAddingAgent] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const connectDialog = useRef<HTMLDialogElement>(null);
  const [workspace, setWorkspace] = useState("");
  const [selected, select] = useState("");
  const [error, setError] = useState("");
  const [lifetime, setLifetime] = useState("30");
  const [key, setKey] = useState("");
  const [editor, setEditor] = useState<{ agent: string; connection?: string }>();
  const [busy, setBusy] = useState(false);
  const ask = useConfirmation();
  const notify = useNotify();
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
  const prompt = agent && setupPrompt(window.location.hostname, agent.id);
  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      notify("Setup prompt copied");
    } catch {
      setError("Open MCP setup and select the prompt to copy it manually.");
    }
  }
  const roles = data?.roles.filter((r) => r.org_id === org) ?? [];
  const environments = data?.environments.filter((e) => e.org_id === org) ?? [];
  const links = data?.connections.filter((l) => l.agent_id === agent?.id) ?? [];
  const secretsLink = (link?: Dashboard["connections"][number]) =>
    link
      ? "/dashboard/secrets?project=" +
        link.project_id +
        (link.pending_env ? "&environment=" + link.pending_env : "")
      : "/dashboard/secrets";
  const available = data?.projects.filter((p) => p.org_id === org) ?? [];
  const projects = available.filter((p) => !links.some((l) => l.project_id === p.id));
  const projectId = projects.find((p) => p.id === project)?.id ?? "";
  const grants = data?.grants.filter((g) => g.agent_id === agent?.id) ?? [];
  const pending =
    data?.requests.filter((r) => agents.some((a) => a.id === r.agent_id)) ?? [];
  async function createConnectionProject(name: string) {
    if (busy || !org || !name) return;
    setBusy(true);
    setError("");
    try {
      const created = await api<{ ID: string; Name: string }>("/projects", {
        method: "POST",
        body: JSON.stringify({ org_id: org, name, kind: "cloud" }),
      });
      // Ignore a dashboard refresh that started before the new project existed.
      beginRequest();
      const item = { id: created.ID, name: created.Name, org_id: org };
      setData((prev) => prev && {
        ...prev,
        projects: [...prev.projects.filter((project) => project.id !== item.id), item],
      });
      setProject(item.id);
      setCreatingProject(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create the project.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAgent(action: "suspend" | "resume" | "rotate" | "revoke" | "delete_agent") {
    if (!agent) return;
    const options = {
      suspend: {
        title: `Suspend ${agent.name}?`,
        description: "This pauses the agent’s access and clears its requests. You can resume it later with the same key and permissions.",
        action: "Suspend agent", tone: "warning",
      },
      resume: {
        title: `Resume ${agent.name}?`,
        description: "The agent can use its existing connections and permissions again if its key is still valid.",
        action: "Resume agent", tone: "normal",
      },
      rotate: {
        title: `Rotate the key for ${agent.name}?`,
        description: "The old key will stop working. All connections, requests and grants will be removed. The new key expires in 30 days.",
        action: "Rotate key",
      },
      revoke: {
        title: `Revoke ${agent.name}?`,
        description: "This permanently disables the key and removes all connections, requests and grants. The agent and its activity history remain visible.",
        action: "Revoke agent",
      },
      delete_agent: {
        title: `Delete ${agent.name}?`,
        description: "This permanently removes the agent, its key, connections, requests, grants and activity history. Your projects and saved secrets stay in place.",
        action: "Delete agent",
      },
    } as const;
    if (await ask(options[action])) await send(action);
  }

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
        setLifetime("30");
        setProject("");
        select(result.id);
      }
      if (action === "revoke") setKey("");
      if (action === "delete_agent") {
        setKey("");
        select("");
      }
      if (action === "edit_agent" || action === "edit_connection" || action === "delete_agent")
        setEditor(undefined);
      if (action === "connect") {
        connectDialog.current?.close();
        setConnecting(false);
      }
      notify(
        (
          {
            connect: "Project connected",
            disconnect: "Project disconnected",
            approve: "Request approved",
            deny: "Request denied",
            ungrant: "Access removed",
            suspend: "Agent suspended",
            resume: "Agent resumed",
            edit_agent: "Agent name saved",
            edit_connection: "Project permissions saved",
            revoke: "Agent revoked",
            delete_agent: "Agent deleted",
          } as Record<string, string>
        )[action] ?? "",
      );
      await refreshAgents();
      return true;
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
            Manage project access and approve requested values in Secrets.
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
              setAddingAgent(false);
              select("");
              setEditor(undefined);
              setKey("");
              setProject("");
            }}
          />
        )}
        {agent && (
          <button type="button" className="button accent" aria-expanded={addingAgent}
            aria-controls="create-agent" disabled={busy || !!key}
            onClick={() => setAddingAgent(!addingAgent)}>
            <UserCog /> {addingAgent ? "Cancel" : "New agent"}
          </button>
        )}
        <RefreshButton onClick={refreshAgents} busy={refreshing} disabled={busy} />
      </header>
      {error && !connecting && (data
        ? <Toast kind="error" message={error} onClose={() => setError("")} />
        : <p role="alert">{error}</p>)}
      {!data && !error && <PageLoader label="Loading agents" />}
      {data && !org && (
        <p>Only workspace owners and administrators can manage agents.</p>
      )}
      {data && org && (
        <fieldset disabled={busy} aria-busy={busy}>
          {key && (
            <section role="status">
              <h2>Save this key now</h2>
              <p>
                Save this key separately as ENVI_AGENT_KEY in your agent’s secret settings. The setup prompt excludes it.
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
                    .then(() => notify("Agent key copied"))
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
                        Approving a request does not grant access. Check the agent’s project connections first.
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
          <section id="create-agent" key={org} hidden={!!agent && !addingAgent}>
              <h2>New agent</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  const form = e.currentTarget;
                  send("create", {
                    projects: f.getAll("projects").map((id) => ({
                      project: id,
                      create_env: f.has("create_env-" + id),
                      production: f.has("production-" + id),
                      runtime: f.has("runtime-" + id),
                    })),
                    name: f.get("name"),
                    days: lifetime === "never" ? "never" : Number(lifetime === "custom" ? f.get("days") : lifetime),
                  }).then((saved) => {
                    if (!saved) return;
                    form.reset();
                    setAddingAgent(false);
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
                <div className={styles.lifetime}>
                  Key lifetime
                  <Select
                    ariaLabel="Key lifetime"
                    value={lifetime}
                    onChange={setLifetime}
                    options={[
                      { value: "7", label: "7 days" },
                      { value: "30", label: "30 days (recommended)" },
                      { value: "90", label: "90 days" },
                      { value: "never", label: "Never" },
                      { value: "custom", label: "Custom" },
                    ]}
                  />
                  {lifetime === "custom" && (
                    <label>
                      Number of days
                      <input required name="days" type="number" inputMode="numeric"
                        min="1" max="365" step="1" placeholder="1–365" />
                    </label>
                  )}
                  {lifetime === "never" && (
                    <small>This key stays valid until you rotate or revoke it.</small>
                  )}
                </div>
                <div className={styles.access} role="group" aria-label="Project access">
                  <strong>Project access</strong>
                  {available.length ? (
                    <>
                      <p>Select the projects this agent can work on. Leave all unchecked to grant no access.</p>
                      <div className={styles.projectList}>
                        {available.map((p) => (
                          <div key={p.id} className={styles.projectChoice}>
                            <label>
                              <input type="checkbox" name="projects" value={p.id} />
                              <Folder /> {p.name}
                            </label>
                            <div className={styles.checks}>
                              <label><input type="checkbox" name={"create_env-" + p.id} defaultChecked />Create environments</label>
                              <label><input type="checkbox" name={"production-" + p.id} />Include production</label>
                              <label><input type="checkbox" name={"runtime-" + p.id} />Allow approved tasks</label>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p>When tasks are allowed, newly filled requests follow your Agents setting.</p>
                    </>
                  ) : <p>No cloud projects yet. You can connect projects later.</p>}
                </div>
                <button disabled={!!key} className="button primary">
                  Create agent
                </button>
              </form>
          </section>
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
                      setEditor(undefined);
                      setKey("");
                      setProject("");
                    }}
                  />
                  <p>
                    {agent.expires_at ? `Expires ${new Date(agent.expires_at).toLocaleDateString()}` : "Never expires"} ·{" "}
                    Last used{" "}
                    {agent.last_used_at
                      ? new Date(agent.last_used_at).toLocaleString()
                      : "never"}
                  </p>
                </header>
                <div className={styles.agentActions}>
                  <div className={styles.actions} role="group" aria-label="Manage agent">
                    <button type="button" className="button secondary" onClick={() => setEditor({ agent: agent.id })}>
                      <Pencil /> Edit agent
                    </button>
                    {agent.state !== "revoked" && (
                      <>
                        <button type="button" className="button secondary"
                          onClick={() => changeAgent(agent.state === "active" ? "suspend" : "resume")}>
                          {agent.state === "active" ? <><Ban /> Suspend agent</> : <><ShieldCheck /> Resume agent</>}
                        </button>
                        <button type="button" className="button secondary" disabled={!!key} onClick={() => changeAgent("rotate")}>
                          <RotateCw /> Rotate key
                        </button>
                      </>
                    )}
                  </div>
                  <div className={styles.actions} role="group" aria-label="Remove agent access">
                    {agent.state !== "revoked" && (
                      <button type="button" className="button secondary" onClick={() => changeAgent("revoke")}>
                        Revoke key
                      </button>
                    )}
                    <button type="button" className={`button ${styles.deleteAgent}`} onClick={() => changeAgent("delete_agent")}>
                      <Trash2 /> Delete agent
                    </button>
                  </div>
                </div>
                {editor?.agent === agent.id && !editor.connection && (
                  <form key={agent.id} onSubmit={(event) => {
                    event.preventDefault();
                    const fields = new FormData(event.currentTarget);
                    void send("edit_agent", { name: fields.get("name") });
                  }}>
                    <label>Agent name<input name="name" required maxLength={80} defaultValue={agent.name} /></label>
                    <div className={styles.actions}>
                      <button className="button primary">Save name</button>
                      <button type="button" className="button secondary" onClick={() => setEditor(undefined)}>Cancel</button>
                    </div>
                  </form>
                )}
                {prompt && (
                  <div className={styles.setup}>
                    <details key={agent.id}>
                      <summary>MCP setup</summary>
                      <p>Paste this prompt into your agent’s chat to connect as <strong>{agent.name}</strong>. It contains no secret values.</p>
                      <pre>{prompt}</pre>
                    </details>
                    <button type="button" className="button secondary" onClick={copyPrompt}>
                      <Clipboard /> Copy prompt
                    </button>
                  </div>
                )}
                <div className={styles.connectionHeading}>
                  <div>
                    <h2>Project connections</h2>
                    {!links.length && <p>No project connected</p>}
                  </div>
                  {agent.state !== "revoked" && (
                    <button type="button" className="button secondary" aria-haspopup="dialog"
                      onClick={() => {
                        setProject("");
                        setError("");
                        connectDialog.current?.querySelector("form")?.reset();
                        setCreatingProject(projects.length === 0);
                        setConnecting(true);
                        connectDialog.current?.showModal();
                      }}>
                      <Plus /> {available.length ? "Connect project" : "Create project"}
                    </button>
                  )}
                </div>
                {links.length > 0 && <div className={styles.connectionList}>
                  {links.map((l) => (
                    <article key={l.id} className={styles.connectionCard}>
                      <div className={styles.connectionDetails}>
                        <span className={styles.connectionIcon}><Folder /></span>
                        <div>
                          <h3>{data.projects.find((p) => p.id === l.project_id)?.name ?? "Connected project"}</h3>
                          <ul className={styles.connectionPermissions} aria-label="Enabled project permissions">
                            <li>{l.production ? "Includes production" : "Non-production"}</li>
                            <li>{l.create_env ? "Create environments" : "Existing environments"}</li>
                            <li>{l.runtime ? "Tasks allowed" : "Setup only"}</li>
                          </ul>
                        </div>
                      </div>
                      <div className={styles.connectionFooter}>
                        <Link className={styles.connectionSecrets} href={secretsLink(l)}>
                          {l.missing === 0 ? "No missing secrets" : `${l.missing} missing secret${l.missing === 1 ? "" : "s"}`} <ArrowRight />
                        </Link>
                        <div className={styles.connectionActions}>
                          <button type="button" className="button secondary"
                            onClick={() => setEditor({ agent: agent.id, connection: l.id })}>
                            <Pencil /> Edit permissions
                          </button>
                          <button type="button" className="button danger-text"
                            onClick={async () => {
                              if (await ask({
                                title: `Disconnect ${data.projects.find((p) => p.id === l.project_id)?.name ?? "project"}?`,
                                description: `This removes ${agent.name}’s connection and its requests. Saved secrets stay in the project.`,
                                action: "Disconnect",
                              })) await send("disconnect", { connection: l.id });
                            }}>
                            Disconnect
                          </button>
                        </div>
                      </div>
                      {editor?.agent === agent.id && editor.connection === l.id && (
                        <form className={styles.permissionForm} onSubmit={(event) => {
                          event.preventDefault();
                          const fields = new FormData(event.currentTarget);
                          void send("edit_connection", {
                            connection: l.id,
                            create_env: fields.has("create_env"),
                            production: fields.has("production"),
                            runtime: fields.has("runtime"),
                          });
                        }}>
                          <div className={styles.checks} role="group" aria-label="Project permissions">
                            <label><input type="checkbox" name="create_env" defaultChecked={l.create_env} />Create environments</label>
                            <label><input type="checkbox" name="production" defaultChecked={l.production} />Include production</label>
                            <label><input type="checkbox" name="runtime" defaultChecked={l.runtime} />Allow approved tasks</label>
                          </div>
                          <p>Turning off task or production access clears affected approvals. Approve those values again in Secrets if access is restored.</p>
                          <div className={styles.actions}>
                            <button className="button primary">Save permissions</button>
                            <button type="button" className="button secondary" onClick={() => setEditor(undefined)}>Cancel</button>
                          </div>
                        </form>
                      )}
                    </article>
                  ))}
                </div>}
                {agent.state !== "revoked" && (
                  <dialog key={agent.id} ref={connectDialog} className={`${dialogStyles.dialog} ${styles.connectDialog}`}
                    aria-labelledby="connect-project-title" aria-describedby="connect-project-description"
                    onCancel={(event) => { if (busy) event.preventDefault(); }}
                    onClose={() => {
                      setConnecting(false);
                      setError("");
                    }}>
                    <div className={styles.connectContent}>
                      <div>
                        <h2 id="connect-project-title">{creatingProject ? "Create project" : "Connect project"}</h2>
                        <p id="connect-project-description">
                          {creatingProject ? "Create a cloud project, then choose the agent’s access." : `Choose what ${agent.name} can do in the project.`}
                        </p>
                      </div>
                      <form key={String(creatingProject)} onSubmit={(event) => {
                        event.preventDefault();
                        const fields = new FormData(event.currentTarget);
                        if (creatingProject) {
                          void createConnectionProject(String(fields.get("name") ?? "").trim());
                        } else if (projectId) {
                          void send("connect", {
                            project: projectId,
                            create_env: fields.has("create_env"),
                            production: fields.has("production"),
                            runtime: fields.has("runtime"),
                          });
                        }
                      }}>
                        {creatingProject ? (
                          <label>
                            Project name
                            <input name="name" required maxLength={80} placeholder="e.g. Waitlist" />
                          </label>
                        ) : (
                          <>
                            <div className={styles.picker}>
                              <div className={styles.pickerHeading}>
                                <span>Project</span>
                                <button type="button" className="link-button" onClick={() => {
                                  setError("");
                                  setCreatingProject(true);
                                }}>New project</button>
                              </div>
                              <Select
                                ariaLabel="Project"
                                value={projectId}
                                onChange={setProject}
                                placeholder="Choose a project"
                                options={projects.map((p) => ({ value: p.id, label: p.name }))}
                              />
                            </div>
                            <div className={styles.permissionList} role="group" aria-label="Project permissions">
                              <label><input type="checkbox" name="create_env" defaultChecked />Create environments</label>
                              <label><input type="checkbox" name="production" />Include production</label>
                              <label>
                                <input type="checkbox" name="runtime" />
                                <span>Allow approved tasks<small>New requests follow your Agents setting. Existing values require approval.</small></span>
                              </label>
                            </div>
                          </>
                        )}
                        {connecting && error && <p role="alert">{error}</p>}
                        <div className={styles.connectFooter}>
                          <button type="button" className="button secondary" onClick={() => {
                            if (creatingProject && projects.length) {
                              setError("");
                              setCreatingProject(false);
                            } else connectDialog.current?.close();
                          }}>{creatingProject && projects.length ? "Back" : "Cancel"}</button>
                          <button disabled={!creatingProject && !projectId} className="button primary">
                            {creatingProject ? (busy ? "Creating…" : "Create project") : (busy ? "Connecting…" : "Connect project")}
                          </button>
                        </div>
                      </form>
                    </div>
                  </dialog>
                )}
              </section>
              {grants.length > 0 && <details>
                <summary>
                  <KeyRound /> Existing secret grants (
                  {grants.length})
                </summary>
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
              </details>}
            </>
          )}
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
