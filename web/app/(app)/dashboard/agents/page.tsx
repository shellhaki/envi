"use client";
import { useConfirmation } from "@/components/confirmation";
import AccessExpiry, { accessMinutes } from "@/components/access-expiry";
import { Retry, Skeleton } from "../resource";
import { ProjectNavigation } from "@/components/project-navigation";
import { AgentMark, deadline } from "./presence";
import { relativeTime } from "@/lib/utils";
import Thread from "./thread";
import { Check, ChevronDown, TriangleAlert, Search, LayoutGrid, List } from "lucide-react";
import RefreshButton from "@/components/refresh-button";
import { useContext, useEffect, useState } from "react";
import Toast, { ToastMessage, ToastProvider, useNotify } from "@/components/toast";
import Select from "@/components/select";
import Link from "next/link";
import {
  Folder,
  ArrowRight,
  KeyRound,
  Clipboard,
  Pencil,
  RotateCw,
  ShieldCheck,
  Ban,
  Trash2,
  Plus,
} from "lucide-react";
import { api } from "@/lib/api";
import { setupPrompt } from "./setup-prompt";
import styles from "./agents.module.css";
import FormDialog from "@/components/form-dialog";

import { load, type Dashboard } from "./model";
import { AgentLimitBody, AgentUsage } from "./agent-usage";
import { projectFleet, filterAgents, sparkline, waitingFor, type FleetFilter } from "./fleet";
import { NeedsYou, ReceiptList, useApprovals } from "./approvals";

export default function Agents() {
  const scope = useContext(ProjectNavigation);
  const [filter, setFilter] = useState("");
  const scopedId = scope?.id;
  const [tab, setTab] = useState("Activity");
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>("all");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [requestId, setRequestId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const [data, setData] = useState<Dashboard>();
  const [project, setProject] = useState("");
  const [addingAgent, setAddingAgent] = useState(false);
  const [limitMessage, setLimitMessage] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [workspace, setWorkspace] = useState("");
  const [selected, select] = useState("");
  const [error, setError] = useState("");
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
    let initial = true;
    const refresh = () => {
      if (document.hidden) return;
      const current = beginRequest();
      load()
        .then((d) => {
          if (!current()) return;
          setData(d);
          setLoadError("");
          if (initial) {
            initial = false;
            const params = new URLSearchParams(location.search);
            const requested = (scopedId ? projectFleet(d, scopedId).agents : d.agents).find((a) => a.id === params.get("agent"));
            if (requested) {
              select(requested.id);
              setWorkspace(requested.org_id);
              setDetailsOpen(true);
            }
            setAddingAgent(!!scopedId && params.has("new"));
            setRequestId(params.get("request") || "");
            if (params.get("view") === "access") setTab("Project access");
          }
        })
        .catch((e) => {
          if (current()) setLoadError(e.message);
        });
    };
    refresh();
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      beginRequest();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [beginRequest, scopedId]);
  async function refreshAgents() {
    const current = beginRequest();
    setRefreshing(true);
    setError("");
    try {
      const next = await load();
      if (current()) {
        setData(next);
        setLoadError("");
      }
    } catch (e) {
      if (current()) setLoadError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }
  const fleet = scopedId && data ? projectFleet(data, scopedId) : undefined;
  const org = scopedId ? fleet?.project?.org_id : workspace || data?.orgs[0]?.id;
  const allAgents = data?.agents.filter((a) => a.org_id === org) ?? [];
  const agents = fleet?.agents ?? allAgents;
  const requests = fleet?.requests ?? data?.requests ?? [];
  const orgEntry = data?.orgs.find((o) => o.id === org);
  const agentLimit = orgEntry?.agent_limit ?? null;
  const agentsUsed = orgEntry?.agents_used ?? allAgents.filter((a) => a.state !== "revoked").length;
  const atAgentLimit = agentLimit != null && agentsUsed >= agentLimit;
  const approvals = useApprovals(
    (fleet?.environments ?? data?.environments.filter((e) => e.org_id === org) ?? []).map((e) => e.id),
  );
  const waiting = waitingFor(agents, requests, approvals.cards);
  const waitingCount = [...waiting.values()].reduce((sum, n) => sum + n, 0);
  const visibleAgents = filterAgents(agents, filter, fleetFilter, waiting);
  const agent = agents.find((a) => a.id === selected) ?? agents[0];
  const prompt = agent && setupPrompt(window.location.hostname, agent.id);
  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied("prompt");
    } catch {
      setError("Open MCP setup and select the prompt to copy it manually.");
    }
  }
  const roles = data?.roles.filter((r) => r.org_id === org) ?? [];
  const environments = data?.environments.filter((e) => e.org_id === org) ?? [];
  const links = data?.connections.filter((l) => l.agent_id === agent?.id)
    .sort((a, b) => Number(b.project_id === scopedId) - Number(a.project_id === scopedId)) ?? [];
  const secretsLink = (link?: Dashboard["connections"][number]) =>
    link
      ? "/dashboard/secrets?requests=1&project=" +
        link.project_id +
        (link.pending_env ? "&environment=" + link.pending_env : "")
      : "/dashboard/secrets";
  const available = data?.projects.filter((p) => p.org_id === org) ?? [];
  const projects = available.filter((p) => !links.some((l) => l.project_id === p.id));
  const projectId = projects.find((p) => p.id === project)?.id ?? "";
  const grants = data?.grants.filter((g) => g.agent_id === agent?.id) ?? [];
  function closeForm() {
    setError("");
    setLimitMessage("");
    setAddingAgent(false);
    setConnecting(false);
    setEditor(undefined);
    const url = new URL(location.href);
    if (url.searchParams.has("new")) {
      url.searchParams.delete("new");
      history.replaceState(history.state, "", url);
    }
  }
  function showAgent(id: string) {
    select(id);
    closeForm();
    setNotice("");
    setProject("");
    setTab("Activity");
    setCopied("");
    setRequestId("");
    setDetailsOpen(true);
  }
  function closeDetails() {
    setDetailsOpen(false);
    closeForm();
    const url = new URL(location.href);
    if (url.searchParams.has("agent")) {
      for (const key of ["agent", "request", "view"]) url.searchParams.delete(key);
      history.replaceState(history.state, "", url);
    }
  }
  function openConnection() {
    setProject("");
    setError("");
    setCreatingProject(projects.length === 0);
    setTab("Project access");
    setConnecting(true);
  }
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
      setData(
        (prev) =>
          prev && {
            ...prev,
            projects: [...prev.projects.filter((project) => project.id !== item.id), item],
          },
      );
      scope?.refresh();
      setProject(item.id);
      setCreatingProject(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create the project.");
    } finally {
      setBusy(false);
    }
  }

  async function changeAgent(
    action: "suspend" | "resume" | "rotate" | "revoke" | "delete_agent",
  ) {
    if (!agent) return;
    const options = {
      suspend: {
        title: `Suspend ${agent.name}?`,
        description:
          "This pauses the agent’s access and clears its requests across all projects. You can resume it later with the same key and permissions.",
        action: "Suspend agent",
        tone: "warning",
      },
      resume: {
        title: `Resume ${agent.name}?`,
        description:
          "The agent can use its existing connections and permissions again if its key is still valid.",
        action: "Resume agent",
        tone: "normal",
      },
      rotate: {
        title: `Rotate the key for ${agent.name}?`,
        description:
          "The old key will stop working. All connections, requests and grants will be removed. The new key keeps the current expiry setting.",
        action: "Rotate key",
      },
      revoke: {
        title: `Revoke ${agent.name}?`,
        description:
          "This permanently disables the key and removes all connections, requests and grants. The agent and its activity history remain visible.",
        action: "Revoke agent",
      },
      delete_agent: {
        title: `Delete ${agent.name}?`,
        description:
          "This permanently removes the agent, its key, connections, requests, grants and activity history. Your projects and saved secrets stay in place.",
        action: "Delete agent",
      },
    } as const;
    if (await ask(options[action])) await send(action, {}, agent.id);
  }

  async function send(action: string, body: Record<string, unknown> = {}, targetId?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ id: string; key?: string }>("/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org, agent: action === "create" ? undefined : targetId ?? agent?.id, action, ...body }),
      });

      if (result.key) {
        closeForm();
        setKey(result.key);
        setTab("Activity");
        setCopied("");
        setFilter("");
        setFleetFilter("all");
        setProject("");
        select(result.id);
      }
      if (action === "revoke") setKey("");
      if (action === "delete_agent") {
        setKey("");
        closeDetails();
        select("");
      }
      if (action === "edit_agent" || action === "edit_connection" || action === "delete_agent")
        setEditor(undefined);
      if (action === "connect") {
        setConnecting(false);
      }
      const feedback = detailsOpen && action !== "delete_agent" ? setNotice : notify;
      feedback(
        (
          {
            connect: "Project connected",
            disconnect: "Project disconnected",
            approve: "Request approved",
            deny: "Request denied",
            ungrant: "Access removed",
            suspend: "Agent suspended",
            resume: "Agent resumed",
            edit_agent: "Agent settings saved",
            edit_connection: "Project permissions saved",
            revoke: "Agent revoked",
            delete_agent: "Agent deleted",
          } as Record<string, string>
        )[action] ?? "",
      );
      await refreshAgents();
      return true;
    } catch (e) {
      // The free plan's agent limit: swap the create form for the upgrade
      // prompt, with the server's message, instead of a bare error.
      if (action === "create" && (e as { status?: number })?.status === 402) {
        setLimitMessage(e instanceof Error ? e.message : "");
        setError("");
        void refreshAgents();
      } else {
        setError(e instanceof Error ? e.message : "Check the result before retrying.");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <main id="main-content" className={styles.page + " product-page agent-page"}>
      <header>
        <div>
          <h1>{scopedId ? "Agents" : "Workspace agents"}</h1>
          <p>{scopedId ? "Review requests and manage access to this project." : "Manage shared agents and connect them to projects."}</p>
          {data && org && <AgentUsage used={agentsUsed} limit={agentLimit} />}
        </div>
        {!scopedId && data && data.orgs.length > 1 && (
          <Select
            ariaLabel="Workspace"
            disabled={busy || !!key}
            value={org}
            options={data.orgs.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(value) => {
              setWorkspace(value);
              setAddingAgent(false);
              setLimitMessage("");
              select("");
              setEditor(undefined);
              setKey("");
              setProject("");
            }}
          />
        )}
        {scopedId && org && <Link href="/dashboard/agents?scope=workspace" className="button secondary">All agents</Link>}
        {!scopedId && <Link href="/dashboard/projects" className="button secondary">Open projects</Link>}
        {data && org && scopedId && (
          <button
            type="button"
            className="button accent"
            aria-haspopup="dialog"
            disabled={busy || !!key}
            onClick={() => {
              setError("");
              setAddingAgent(true);
            }}
          >
            <Plus /> New agent
          </button>
        )}
        <RefreshButton onClick={refreshAgents} busy={refreshing} disabled={busy} />
      </header>
      {error &&
        !detailsOpen &&
        !connecting &&
        !addingAgent &&
        !editor &&
        !key &&
        (data ? (
          <Toast kind="error" message={error} onClose={() => setError("")} />
        ) : (
          <p role="alert">{error}</p>
        ))}
      {loadError && <Retry error={loadError} retry={refreshAgents} />}
      {!data && !loadError && <Skeleton rows={6} />}
      {data && !org && <p>{scopedId && scope?.local ? "Agents require a cloud project. Switch to a cloud project to manage agents." : "Only workspace owners and administrators can manage agents."}</p>}
      {data && org && (
        <fieldset disabled={busy} aria-busy={busy}>
          {key && (
            <FormDialog title="Save this key now" className={styles.agentDialog} busy={busy} error={error}>
              <div className={styles.keyContent}>
                <p>
                  Save this key separately as ENVI_AGENT_KEY in your agent’s secret settings. The setup prompt
                  excludes it. You won’t see it again.
                </p>
                <input
                  data-initial-focus
                  aria-label="One-time agent key"
                  type="password"
                  readOnly
                  value={key}
                  onFocus={(e) => e.target.select()}
                />
                <div className={styles.connectFooter}>
                  <button
                    className="button primary"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(key);
                        setError("");
                        setCopied("key");
                      } catch {
                        setError("Select the key and copy it manually.");
                      }
                    }}
                  >
                    {copied === "key" ? "Copied" : "Copy key"}
                  </button>
                  <button
                    className="button secondary"
                    onClick={() => {
                      setError("");
                      setKey("");
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            </FormDialog>
          )}
          {!agent && !loadError && (
            <section className={styles.empty}>
              <AgentMark id="new" size={40} />
              <h2>{scopedId ? "No agents connected" : "No agents yet"}</h2>
              <p>{scopedId ? "Create an agent here or connect an existing one from All agents." : "Open a project and choose Agents to create your first agent."}</p>
            </section>
          )}
          {addingAgent && (atAgentLimit || limitMessage) && (
            <FormDialog
              key={org + "-limit"}
              title="Free plan agent limit"
              close={closeForm}
              className={styles.agentDialog}
              busy={busy}
            >
              <AgentLimitBody used={agentsUsed} limit={agentLimit} message={limitMessage} onClose={closeForm} />
            </FormDialog>
          )}
          {addingAgent && fleet?.project && !atAgentLimit && !limitMessage && (
            <FormDialog
              key={org}
              title="New agent"
              close={closeForm}
              className={styles.agentDialog}
              busy={busy}
              error={error}
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void send("create", {
                    projects: [{
                      project: scopedId,
                      create_env: f.has("create_env"),
                      production: f.has("production"),
                      runtime: f.has("runtime"),
                    }],
                    name: f.get("name"),
                    expires_in_minutes: accessMinutes(f),
                  });
                }}
              >
                <label>
                  Name
                  <input
                    data-initial-focus
                    required
                    maxLength={80}
                    name="name"
                    placeholder="Build assistant"
                  />
                </label>
                <AccessExpiry hint="The timer starts when you create the agent." />
                <div className={styles.access} role="group" aria-label="Project access">
                  <strong>Access to {fleet.project.name}</strong>
                  <div className={styles.checks}>
                    <label><input type="checkbox" name="create_env" defaultChecked /> Create environments</label>
                    <label><input type="checkbox" name="production" /> Include production</label>
                    <label><input type="checkbox" name="runtime" /> Allow approved tasks</label>
                  </div>
                </div>
                <div className={styles.connectFooter}>
                  <button type="button" className="button secondary" onClick={closeForm}>
                    Cancel
                  </button>
                  <button className="button accent">{busy ? "Creating…" : "Create agent"}</button>
                </div>
              </form>
            </FormDialog>
          )}
          {agent && (
            <>
              <NeedsYou cards={approvals.cards} partial={approvals.partial} refresh={approvals.refresh} />
              <div className={styles.toolbar}>
                <label className="panel-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Search agents"
                    aria-label="Search agents"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
                <div className={styles.filters} role="group" aria-label="Filter agents">
                  {(
                    [
                      ["all", "All"],
                      ["active", "Active"],
                      ["suspended", "Suspended"],
                      ["waiting", "Waiting"],
                    ] as [FleetFilter, string][]
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={fleetFilter === value}
                      onClick={() => setFleetFilter(value)}
                    >
                      {label}
                      {value === "waiting" && waitingCount > 0 && ` · ${waitingCount}`}
                    </button>
                  ))}
                </div>
                <div className="view-switch" role="group" aria-label="Agent view">
                  <button type="button" className="icon-button" aria-label="Cards" title="Cards" aria-pressed={view === "cards"} onClick={() => setView("cards")}>
                    <LayoutGrid aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-button" aria-label="Table" title="Table" aria-pressed={view === "table"} onClick={() => setView("table")}>
                    <List aria-hidden="true" />
                  </button>
                </div>
              </div>
              {!visibleAgents.length && (
                <section className={styles.empty}>
                  <h2>No matching agents</h2>
                  <p>Try a different name or status.</p>
                  <button type="button" className="button secondary" onClick={() => {
                    setFilter("");
                    setFleetFilter("all");
                  }}>Clear filters</button>
                </section>
              )}
              {view === "cards" && visibleAgents.length > 0 && (
                <div className={styles.fleet}>
                  {visibleAgents.map((a) => {
                    const n = waiting.get(a.id) ?? 0;
                    const agentLinks = (fleet?.connections ?? data.connections).filter((c) => c.agent_id === a.id);
                    const agentEvents = data.events.filter((e) => e.agent_id === a.id);
                    const buckets = sparkline(agentEvents);
                    const peak = Math.max(1, ...buckets);
                    const total = buckets.reduce((sum, count) => sum + count, 0);
                    const production = agentLinks.some(c => c.production);
                    return (
                      <article key={a.id} className={styles.agentCard} data-state={a.state}>
                        <header>
                          <AgentMark id={a.id} size={40} />
                          <div>
                            <h2>{a.name}</h2>
                            <small>{a.last_used_at ? "Last used " + relativeTime(a.last_used_at) : "Never used"}</small>
                          </div>
                          <span className={styles.health} data-state={a.access_status}>{a.access_status}</span>
                        </header>
                        <dl className={styles.facts}>
                          {!scopedId && <div><dt>Projects</dt><dd>{agentLinks.length ? agentLinks.map(c =>
                            data.projects.find(p => p.id === c.project_id)?.name ?? "Unknown project").join(", ") : "None connected"}</dd></div>}
                          <div><dt>{a.access_status === "active" ? "Access" : "Configured scope"}</dt><dd>
                            {agentLinks.length ? <>
                              {production && <span className={styles.production}><TriangleAlert aria-hidden="true" /> Production · </span>}
                              {agentLinks.some(c => c.runtime) ? "Tasks allowed" : "Setup only"}
                            </> : data.grants.some(g => g.agent_id === a.id) ? "Secret grants" : "No access"}
                          </dd></div>
                          <div><dt>Key expiry</dt><dd className={deadline(a) ? "risk" : ""}>
                            {a.expires_at ? new Date(a.expires_at).toLocaleDateString(undefined, {dateStyle: "medium"}) : "No expiry"}
                          </dd></div>
                        </dl>
                        <footer className={styles.cardFooter}>
                          <span className={styles.trend} title="Agent activity across all projects in the last seven days">
                            {total > 0 && <span className={styles.spark} aria-hidden="true">
                              {buckets.map((count, i) => (
                                <span key={i} style={{ height: count ? Math.max(2, (count / peak) * 20) : 0 }} />
                              ))}
                            </span>}
                            {total} {total === 1 ? "event" : "events"} · 7d
                          </span>
                          <button type="button" disabled={!!key} aria-haspopup="dialog"
                            aria-label={n ? "Review requests for " + a.name : "Manage " + a.name}
                            data-pending={n > 0} onClick={() => showAgent(a.id)}>
                            {n ? "Review (" + n + ")" : "Manage"} <ArrowRight aria-hidden="true" />
                          </button>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              )}
              {view === "table" && visibleAgents.length > 0 && (
                <div className={styles.tableWrap}>
                  <table className={styles.fleetTable}>
                    <thead>
                      <tr>
                        <th scope="col">Agent</th>
                        <th scope="col">State</th>
                        <th scope="col">Projects</th>
                        <th scope="col">Waiting</th>
                        <th scope="col">Last used</th>
                        <th scope="col">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleAgents.map((a) => (
                        <tr key={a.id}>
                          <th scope="row">
                            <AgentMark id={a.id} /> {a.name}
                          </th>
                          <td data-label="State" className={styles.health} data-state={a.access_status}>{a.access_status}</td>
                          <td data-label="Projects">{data.connections.filter((c) => c.agent_id === a.id).length}</td>
                          <td data-label="Waiting">{waiting.get(a.id) ?? 0}</td>
                          <td data-label="Last used">{a.last_used_at ? relativeTime(a.last_used_at) : "Never"}</td>
                          <td>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={!!key}
                              aria-haspopup="dialog"
                              aria-label={"Manage " + a.name}
                              onClick={() => showAgent(a.id)}
                            >
                              Manage
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {detailsOpen && agent.id === selected && (
                <FormDialog
                  key={agent.id}
                  className={styles.detailDialog}
                  close={closeDetails}
                  busy={busy}
                  title={<span className="sr-only">{agent.name} details</span>}
                  error={!connecting && !editor ? error || loadError : ""}
                >
                {notice && <div className="toast-stack">
                  <ToastMessage message={notice} kind="notice" onClose={() => setNotice("")} />
                </div>}
                <div className={styles.detail}>
                <header>
                  <div className={styles.identity}>
                    <AgentMark id={agent.id} size={40} />
                    <div>
                      <h2>
                        {agent.name} <span data-state={agent.access_status}>{agent.access_status} key</span>
                      </h2>
                      <small>
                        {agent.last_used_at ? "Last used " + relativeTime(agent.last_used_at) : "Never used"} ·{" "}
                        <span className={deadline(agent) ? "risk" : ""}>
                          {agent.expires_at
                            ? "Key expiry " + new Date(agent.expires_at).toLocaleString()
                            : "No expiry"}
                        </span>
                      </small>
                    </div>
                  </div>
                  <div className={styles.agentActions}>
                    <div className={styles.actions} role="group" aria-label="Manage agent">
                      <button
                        type="button"
                        className="button secondary"
                        aria-haspopup="dialog"
                        onClick={() => {
                          setError("");
                          setEditor({ agent: agent.id });
                        }}
                      >
                        <Pencil /> Edit
                      </button>
                      {agent.state !== "revoked" && (
                        <>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => changeAgent(agent.state === "active" ? "suspend" : "resume")}
                          >
                            {agent.state === "active" ? (
                              <>
                                <Ban /> Suspend
                              </>
                            ) : (
                              <>
                                <ShieldCheck /> Resume
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            disabled={!!key}
                            onClick={() => changeAgent("rotate")}
                          >
                            <RotateCw /> Rotate key
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </header>
                {editor?.agent === agent.id && !editor.connection && (
                  <FormDialog
                    className={styles.agentDialog}
                    title="Edit agent"
                    busy={busy}
                    close={closeForm}
                    error={error}
                  >
                    <form
                      key={agent.id}
                      onSubmit={(event) => {
                        event.preventDefault();
                        const fields = new FormData(event.currentTarget);
                        void send("edit_agent", {
                          name: fields.get("name"),
                          expires_in_minutes: agent.state === "revoked" ? undefined : accessMinutes(fields),
                        });
                      }}
                    >
                      <label>
                        Agent name
                        <input
                          data-initial-focus
                          name="name"
                          required
                          maxLength={80}
                          defaultValue={agent.name}
                        />
                      </label>
                      {agent.state !== "revoked" && (
                        <AccessExpiry
                          expiresAt={agent.expires_at}
                          hint="Choose a duration to start a new timer when you save."
                        />
                      )}
                      <div className={styles.connectFooter}>
                        <button type="button" className="button secondary" onClick={closeForm}>
                          Cancel
                        </button>
                        <button className="button accent">Save changes</button>
                      </div>
                    </form>
                  </FormDialog>
                )}
                <div className="studio-tabs" role="group" aria-label="Agent views">
                  {["Activity", "Project access", "MCP setup"].map((t) => (
                    <button
                      key={t}
                      aria-pressed={tab === t}
                      aria-expanded={t === "MCP setup" ? tab === t : undefined}
                      onClick={() => setTab(t === "MCP setup" && tab === t ? "Activity" : t)}
                    >
                      {t}
                      {t === "MCP setup" && <ChevronDown />}
                    </button>
                  ))}
                </div>
                {tab === "Activity" && (
                  <>
                    {!links.length && (
                      <div className={styles.connectionHeading}>
                        <p>No project connected</p>
                        {agent.state !== "revoked" && (
                          <button
                            className="button secondary"
                            aria-haspopup="dialog"
                            onClick={openConnection}
                          >
                            {available.length ? "Connect project" : "Create project"}
                          </button>
                        )}
                      </div>
                    )}
                    <ToastProvider>
                      <NeedsYou cards={approvals.cards.filter(card => card.agent === agent.name)}
                        partial={approvals.partial} refresh={approvals.refresh} />
                    </ToastProvider>
                    {scopedId && links.length > 1 && <p>Requests are for this project. Activity includes all connected projects.</p>}
                    <Thread
                      data={{ ...data, requests }}
                      agent={agent}
                      blocked={!!loadError}
                      send={send}
                      requestId={requestId}
                    />
                  </>
                )}
                {tab === "MCP setup" && prompt && (
                  <div className={styles.setup}>
                    <div>
                      <h3>Connect {agent.name}</h3>
                      <p>
                        1. Save its key as <code>ENVI_AGENT_KEY</code> in the agent’s secret settings.
                      </p>
                      <p>2. Give your agent this prompt. It contains no secret values.</p>
                    </div>
                    <button type="button" className="button secondary" onClick={copyPrompt}>
                      <Clipboard />
                      {copied === "prompt" ? "Copied" : "Copy prompt"}
                    </button>
                    <pre>{prompt}</pre>
                  </div>
                )}
                <div hidden={tab !== "Project access"}>
                  <div className={styles.connectionHeading}>
                    <div>
                      <h2>Project connections</h2>
                      {!links.length && <p>No project connected</p>}
                    </div>
                    {agent.state !== "revoked" && (
                      <button
                        type="button"
                        className="button secondary"
                        aria-haspopup="dialog"
                        onClick={openConnection}
                      >
                        <Plus /> {available.length ? "Connect project" : "Create project"}
                      </button>
                    )}
                  </div>
                  {links.length > 0 && (
                    <div className={styles.connectionList}>
                      {links.map((l) => (
                        <article key={l.id} className={styles.connectionCard}>
                          <div className={styles.connectionDetails}>
                            <span className={styles.connectionIcon}>
                              <Folder />
                            </span>
                            <div>
                              <h3>
                                {data.projects.find((p) => p.id === l.project_id)?.name ??
                                  "Connected project"}
                              </h3>
                              <ul
                                className={styles.connectionPermissions}
                                aria-label="Enabled project permissions"
                              >
                                <li
                                  title="Whether this connection can include production environments"
                                  className={l.production ? "risk" : ""}
                                >
                                  {l.production && <TriangleAlert />}{" "}
                                  {l.production ? "Includes production" : "Non-production"}
                                </li>
                                <li title="Whether the agent can create new environments">
                                  {l.create_env ? "Create environments" : "Existing environments"}
                                </li>
                                <li title="Whether approved tasks can receive secret values">
                                  {l.runtime ? "Tasks allowed" : "Setup only"}
                                </li>
                              </ul>
                            </div>
                          </div>
                          <div className={styles.connectionFooter}>
                            {l.missing === 0 && !l.pending_env ? (
                              <span className={styles.ready}>
                                <Check /> All required values filled
                              </span>
                            ) : (
                              <Link className={styles.connectionSecrets} href={secretsLink(l)}>
                                {l.missing ? "Fill missing values (" + l.missing + ")" : "Review requests"}{" "}
                                <ArrowRight />
                              </Link>
                            )}
                            <div className={styles.connectionActions}>
                              <button
                                type="button"
                                className="button secondary"
                                aria-haspopup="dialog"
                                onClick={() => {
                                  setError("");
                                  setEditor({ agent: agent.id, connection: l.id });
                                }}
                              >
                                <Pencil /> Edit permissions
                              </button>
                              <button
                                type="button"
                                className="button danger-text"
                                onClick={async () => {
                                  if (
                                    await ask({
                                      title: `Disconnect ${data.projects.find((p) => p.id === l.project_id)?.name ?? "project"}?`,
                                      description: `This removes ${agent.name}’s connection and its requests. Saved secrets stay in the project.`,
                                      action: "Disconnect",
                                    })
                                  )
                                    await send("disconnect", { connection: l.id });
                                }}
                              >
                                Disconnect
                              </button>
                            </div>
                          </div>
                          {editor?.agent === agent.id && editor.connection === l.id && (
                            <FormDialog
                              className={styles.agentDialog}
                              title={
                                "Permissions for " +
                                (data.projects.find((p) => p.id === l.project_id)?.name ?? "project")
                              }
                              busy={busy}
                              close={closeForm}
                              error={error}
                            >
                              <form
                                className={styles.permissionForm}
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  const fields = new FormData(event.currentTarget);
                                  void send("edit_connection", {
                                    connection: l.id,
                                    create_env: fields.has("create_env"),
                                    production: fields.has("production"),
                                    runtime: fields.has("runtime"),
                                  });
                                }}
                              >
                                <div className={styles.checks} role="group" aria-label="Project permissions">
                                  <label>
                                    <input type="checkbox" name="create_env" defaultChecked={l.create_env} />
                                    Create environments
                                  </label>
                                  <label>
                                    <input type="checkbox" name="production" defaultChecked={l.production} />
                                    Include production
                                  </label>
                                  <label>
                                    <input type="checkbox" name="runtime" defaultChecked={l.runtime} />
                                    Allow approved tasks
                                  </label>
                                </div>
                                <p>
                                  Turning off task or production access clears affected approvals. Approve
                                  those values again in Secrets if access is restored.
                                </p>
                                <div className={styles.connectFooter}>
                                  <button type="button" className="button secondary" onClick={closeForm}>
                                    Cancel
                                  </button>
                                  <button className="button accent">Save permissions</button>
                                </div>
                              </form>
                            </FormDialog>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                  {connecting && agent.state !== "revoked" && (
                    <FormDialog
                      className={styles.agentDialog}
                      title={creatingProject ? "Create project" : "Connect project"}
                      close={closeForm}
                      busy={busy}
                    >
                      <p id="connect-project-description">
                        {creatingProject
                          ? "Create a cloud project, then choose the agent’s access."
                          : `Choose what ${agent.name} can do in the project.`}
                      </p>
                      <form
                        key={String(creatingProject)}
                        onSubmit={(event) => {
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
                        }}
                      >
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
                                <button
                                  type="button"
                                  className="link-button"
                                  onClick={() => {
                                    setError("");
                                    setCreatingProject(true);
                                  }}
                                >
                                  New project
                                </button>
                              </div>
                              <Select
                                ariaLabel="Project"
                                value={projectId}
                                onChange={setProject}
                                placeholder="Choose a project"
                                options={projects.map((p) => ({ value: p.id, label: p.name }))}
                              />
                            </div>
                            <div
                              className={styles.permissionList}
                              role="group"
                              aria-label="Project permissions"
                            >
                              <label>
                                <input type="checkbox" name="create_env" defaultChecked />
                                Create environments
                              </label>
                              <label>
                                <input type="checkbox" name="production" />
                                Include production
                              </label>
                              <label>
                                <input type="checkbox" name="runtime" />
                                <span>
                                  Allow approved tasks
                                  <small>
                                    New requests follow your Agents setting. Existing values require approval.
                                  </small>
                                </span>
                              </label>
                            </div>
                          </>
                        )}
                        {connecting && error && <p role="alert">{error}</p>}
                        <div className={styles.connectFooter}>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => {
                              if (creatingProject && projects.length) {
                                setError("");
                                setCreatingProject(false);
                              } else closeForm();
                            }}
                          >
                            {creatingProject && projects.length ? "Back" : "Cancel"}
                          </button>
                          <button disabled={!creatingProject && !projectId} className="button primary">
                            {creatingProject
                              ? busy
                                ? "Creating…"
                                : "Create project"
                              : busy
                                ? "Connecting…"
                                : "Connect project"}
                          </button>
                        </div>
                      </form>
                    </FormDialog>
                  )}
                  {grants.length > 0 && (
                    <details>
                      <summary>
                        <KeyRound /> Existing secret grants ({grants.length})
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
                                {roles.find((r) => r.id === g.role_id)?.name} · {g.repository}{" "}
                                {g.approval ? "Approval required" : ""}
                              </p>
                            </div>
                            <button
                              className="button secondary"
                              onClick={async () => {
                                if (
                                  await ask({
                                    title: "Remove access for " + agent.name + "?",
                                    description: "The agent will lose this grant for " + g.secret_name + ".",
                                    action: "Remove grant",
                                  })
                                )
                                  await send("ungrant", { grant: g.id });
                              }}
                            >
                              Remove
                            </button>
                          </article>
                        );
                      })}
                    </details>
                  )}
                </div>
                <ReceiptList receipts={approvals.receipts.filter((r) => r.agent === agent.name)} />
                <details className={styles.danger}>
                  <summary>Danger zone</summary>
                  <div className={styles.actions} role="group" aria-label="Remove agent access">
                    {agent.state !== "revoked" && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => changeAgent("revoke")}
                      >
                        Revoke key
                      </button>
                    )}
                    <button
                      type="button"
                      className={`button ${styles.deleteAgent}`}
                      onClick={() => changeAgent("delete_agent")}
                    >
                      <Trash2 /> Delete agent
                    </button>
                  </div>
                </details>
                </div>
                </FormDialog>
              )}
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}
