"use client";
import { useConfirmation } from "@/components/confirmation";
import AccessExpiry, { accessMinutes } from "@/components/access-expiry";
import { Retry, Skeleton } from "../resource";
import { ProjectNavigation } from "@/components/project-navigation";
import { AgentMark, deadline } from "./presence";
import { relativeTime } from "@/lib/utils";
import { ApprovalAlerts } from "./alerts";
import Thread from "./thread";
import { Check, ChevronDown, TriangleAlert, Search, X, LayoutGrid, List } from "lucide-react";
import RefreshButton from "@/components/refresh-button";
import { useContext, useEffect, useRef, useState } from "react";
import Toast, { useNotify } from "@/components/toast";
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
  const [projectScoped] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("scope") === "project");
  const [projectOnly, setProjectOnly] = useState(projectScoped);
  // Workspace scope is the default (?scope=workspace from the sidebar):
  // the fleet is never filtered to one project unless the user asks.
  const [tab, setTab] = useState("Activity");
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>("all");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const drawerReturn = useRef<HTMLElement | null>(null);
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
  const [selectedCount, setSelectedCount] = useState(projectScoped ? 1 : 0);
  const [projectFilter, setProjectFilter] = useState("");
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
            const requested = d.agents.find((a) => a.id === params.get("agent"));
            if (requested) {
              select(requested.id);
              setWorkspace(requested.org_id);
              setDrawerOpen(true);
            }
            setAddingAgent(params.has("new"));
            setRequestId(params.get("request") || "");
            if (params.get("view") === "access") setTab("Project access");
          }
        })
        .catch((e) => {
          if (current()) setLoadError(e.message);
        });
    };
    refresh();
    const timer = setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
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
  useEffect(() => {
    if (!drawerOpen) return;
    drawerClose.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      drawerReturn.current?.focus({ preventScroll: true });
    };
  }, [drawerOpen]);
  const currentProject = projectScoped ? data?.projects.find(p => p.id === scope?.id) : undefined;
  const org = projectScoped ? currentProject?.org_id : workspace || data?.orgs[0]?.id;
  const agents = data?.agents.filter((a) => a.org_id === org) ?? [];
  const orgEntry = data?.orgs.find((o) => o.id === org);
  const agentLimit = orgEntry?.agent_limit ?? null;
  const agentsUsed = orgEntry?.agents_used ?? agents.filter((a) => a.state !== "revoked").length;
  const atAgentLimit = agentLimit != null && agentsUsed >= agentLimit;
  const scopedId = projectOnly && (projectScoped || data?.projects.some(p => p.id === scope?.id && p.org_id === org)) ? scope?.id : undefined;
  const fleet = scopedId && data ? projectFleet(data, scopedId) : undefined;
  const pool = fleet?.agents ?? agents;
  const environments = fleet?.environments ?? data?.environments.filter(e => e.org_id === org) ?? [];
  const requests = fleet?.requests ?? data?.requests.filter(r => agents.some(a => a.id === r.agent_id)) ?? [];
  const approvals = useApprovals(environments.map(e => e.id));
  const waiting = waitingFor(pool, requests, approvals.cards);
  const visibleAgents = filterAgents(pool, filter, fleetFilter, waiting);
  const agent = pool.find(a => a.id === selected) ?? pool[0];
  const sessions = data?.sessions?.filter(s => s.agent_id === agent?.id) ?? [];
  const events = (data?.events ?? []).filter(e => !fleet || e.target === scopedId ||
    environments.some(env => env.id === e.target.split("/")[0]) ||
    fleet.grants.some(g => g.id === e.target) || requests.some(r => r.id === e.target) ||
    ["identity","session_started","session_ended"].includes(e.action) || e.target === "identity");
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

  const links = (fleet?.connections ?? data?.connections)?.filter((l) => l.agent_id === agent?.id) ?? [];
  const secretsLink = (link?: Dashboard["connections"][number]) =>
    link
      ? "/dashboard/secrets?requests=1&project=" +
        link.project_id +
        (link.pending_env ? "&environment=" + link.pending_env : "")
      : "/dashboard/secrets";
  const available = data?.projects.filter((p) => p.org_id === org) ?? [];
  const projects = available.filter(p => !data?.connections.some(l => l.agent_id === agent?.id && l.project_id === p.id));
  const projectId = projects.find((p) => p.id === project)?.id ?? "";
  const grants = (fleet?.grants ?? data?.grants)?.filter((g) => g.agent_id === agent?.id) ?? [];
  function closeForm() {
    setError("");
    setLimitMessage("");
    setAddingAgent(false);
    setProjectFilter("");
    setSelectedCount(projectScoped ? 1 : 0);
    setConnecting(false);
    setEditor(undefined);
    const url = new URL(location.href);
    if (url.searchParams.has("new")) {
      url.searchParams.delete("new");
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
    target = agent,
  ) {
    if (!target) return;
    const agent = target;
    const options = {
      suspend: {
        title: `Suspend ${agent.name}?`,
        description:
          "This ends all sessions across every project and clears pending requests. Already issued credentials may remain valid until expiry. You can resume it later with the same key and permissions.",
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
    if (await ask(options[action])) await send(action, {}, target.id);
  }

  async function send(action: string, body: Record<string, unknown> = {}, targetId?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ id: string; key?: string }>("/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ org, agent: targetId ?? agent?.id, action, ...(["approve","deny"].includes(action) ? { project: scopedId } : {}), ...body }),
      });

      if (result.key) {
        closeForm();
        setKey(result.key);
        setTab("Activity");
        setCopied("");
        setFilter("");
        setProjectOnly(projectScoped);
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
            end_session: "Session ended",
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
      {projectScoped && scope?.id && <nav className="project-tabs" aria-label="Project sections">
        {[["Secrets","/dashboard/secrets"],["Rotation","/dashboard/rotation"],["Access","/dashboard/sharing"],["Audit log","/dashboard/activity"],["Insights","/dashboard/insights"],["Settings","/dashboard/settings"]].map(([label,href]) =>
          <Link key={href} href={href + "?project=" + scope.id}>{label}</Link>)}
        <Link href={"/dashboard/agents?scope=project&project=" + scope.id} className="active" aria-current="page">Agents</Link>
      </nav>}
      <header>
        <div>
          <h1>Agents</h1>
          <p>{projectScoped && scope?.id ? "Agents connected to " + (scope.options.find((o) => o.value === scope.id)?.label ?? "this project") + "." : "Review requests, project access and key activity."}</p>
          {data && org && <AgentUsage used={agentsUsed} limit={agentLimit} />}
        </div>
        {org && <ApprovalAlerts ids={[...requests.map(r => r.id), ...approvals.cards.map(c => c.key)]} />}
        {data && !projectScoped && data.orgs.length > 1 && (
          <Select
            ariaLabel="Workspace"
            disabled={busy || !!key}
            value={org}
            options={data.orgs.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(value) => {
              setWorkspace(value);
              setProjectOnly(false);
              setAddingAgent(false);
              setLimitMessage("");
              select("");
              setEditor(undefined);
              setKey("");
              setProject("");
            }}
          />
        )}
        {data && org && (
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
      {data && !org && <p>Only workspace owners and administrators can manage agents.</p>}
      {data && org && (
        <fieldset disabled={busy} aria-busy={busy}>
          {key && (
            <FormDialog title="Save this key now" className={styles.agentDialog} busy={busy} error={error}>
              <div className={styles.keyContent}>
                <p>
                  1. Save the key as <code>ENVI_AGENT_KEY</code> in your MCP client’s secret settings. You won’t see it again.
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
                      setTab("MCP setup");
                      setDrawerOpen(true);
                    }}
                  >
                    Next · Setup prompt
                  </button>
                </div>
              </div>
            </FormDialog>
          )}
          {!agent && !loadError && (
            <section className={styles.empty}>
              <AgentMark id="new" size={40} />
              <h2>{scopedId ? "No agents connected" : "No agents yet"}</h2>
              {scopedId && !projectScoped && <button className="button secondary" onClick={() => setProjectOnly(false)}>Show workspace agents</button>}
              <p>Choose New agent to give an assistant access to selected projects.</p>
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
          {addingAgent && !atAgentLimit && !limitMessage && (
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
                    projects: f.getAll("projects").map((id) => ({
                      project: id,
                      create_env: f.has("create_env-" + id),
                      production: f.has("production-" + id),
                      runtime: f.has("runtime-" + id),
                    })),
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
                  <strong>Project access</strong>
                  {available.length ? (
                    <>
                      <p role="status">
                        {selectedCount
                          ? `${selectedCount} project${selectedCount === 1 ? "" : "s"} selected`
                          : "Select projects now or connect them later."}
                      </p>
                      {available.length > 5 && (
                        <input
                          type="search"
                          aria-label="Search projects"
                          placeholder="Search projects"
                          value={projectFilter}
                          onChange={(event) => setProjectFilter(event.target.value)}
                        />
                      )}
                      <div className={styles.projectList}>
                        {available.map((p) => (
                          <div
                            key={p.id}
                            hidden={!p.name.toLowerCase().includes(projectFilter.trim().toLowerCase())}
                            className={styles.projectChoice}
                          >
                            <label>
                              <input
                                type="checkbox"
                                name="projects"
                                defaultChecked={p.id === currentProject?.id}
                                value={p.id}
                                onChange={(event) => {
                                  const form = event.currentTarget.form!;
                                  setSelectedCount(new FormData(form).getAll("projects").length);
                                }}
                              />
                              <Folder /> {p.name}
                            </label>
                            <div className={styles.checks}>
                              <label>
                                <input type="checkbox" name={"create_env-" + p.id} defaultChecked />
                                Create environments
                              </label>
                              <label>
                                <input type="checkbox" name={"production-" + p.id} />
                                Include production
                              </label>
                              <label>
                                <input type="checkbox" name={"runtime-" + p.id} />
                                Allow approved tasks
                              </label>
                            </div>
                          </div>
                        ))}
                      </div>
                      {!available.some((p) =>
                        p.name.toLowerCase().includes(projectFilter.trim().toLowerCase()),
                      ) && <p>No matching projects.</p>}
                    </>
                  ) : (
                    <p>No cloud projects yet. You can connect projects later.</p>
                  )}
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
              <NeedsYou requests={requests} agents={pool} review={(r, button) => {
                drawerReturn.current = button;
                select(r.agent_id);
                setEditor(undefined);
                setRequestId(r.id);
                setTab("Activity");
                setDrawerOpen(true);
              }} cards={approvals.cards} partial={approvals.partial} refresh={approvals.refresh} />
              <div className={styles.toolbar}>
                <label className={styles.search}>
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
                      {value === "waiting" &&
                        [...waiting.values()].reduce((sum, n) => sum + n, 0) > 0 &&
                        ` · ${[...waiting.values()].reduce((sum, n) => sum + n, 0)}`}
                    </button>
                  ))}
                </div>
                {scope?.id && !projectScoped && data.projects.some(p => p.id === scope.id && p.org_id === org) && (
                  <label className={styles.only}>
                    <input
                      type="checkbox"
                      checked={projectOnly}
                      onChange={(e) => setProjectOnly(e.target.checked)}
                    />
                    Only {scope.options.find((p) => p.value === scope.id)?.label}
                  </label>
                )}
                <div className={styles.viewToggle} role="group" aria-label="Fleet view">
                  <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")}>
                    <LayoutGrid aria-hidden="true" /> Cards
                  </button>
                  <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")}>
                    <List aria-hidden="true" /> Table
                  </button>
                </div>
              </div>
              {!visibleAgents.length && (
                <section className={styles.empty}>
                  <h2>{projectOnly && !filter && fleetFilter === "all" ? "No agents connected" : "No matching agents"}</h2>
                  <p>{projectOnly && !filter && fleetFilter === "all" ? "Create an agent or connect one from the workspace Agents page." : "Try another name or status."}</p>
                </section>
              )}
              {view === "cards" && visibleAgents.length > 0 && (
                <div className={styles.fleet}>
                  {visibleAgents.map((a) => {
                    const n = waiting.get(a.id) ?? 0;
                    const agentLinks = (fleet?.connections ?? data.connections).filter((c) => c.agent_id === a.id);
                    const agentEvents = events.filter((e) => e.agent_id === a.id);
                    const buckets = sparkline(agentEvents);
                    const peak = Math.max(1, ...buckets);
                    const chips = [
                      agentLinks.length
                        ? `${agentLinks.length} project${agentLinks.length === 1 ? "" : "s"}`
                        : "No project",
                      agentLinks.some((c) => c.production) ? "Includes production" : "Non-production",
                      agentLinks.some((c) => c.runtime) ? "Tasks allowed" : "Setup only",
                      ...(n ? [`${n} waiting`] : []),
                    ];
                    const open = (event: React.MouseEvent<HTMLButtonElement>) => {
                      drawerReturn.current = event.currentTarget;
                      select(a.id);
                      setEditor(undefined);
                      setProject("");
                      setTab("Activity");
                      setCopied("");
                      setRequestId("");
                      setDrawerOpen(true);
                    };
                    return (
                      <article key={a.id} className={styles.agentCard} data-state={a.state}>
                        <header>
                          <AgentMark id={a.id} size={40} />
                          <div>
                            <h2>{a.name}</h2>
                            <small>
                              {agentLinks.length
                                ? agentLinks
                                    .map((c) => data.projects.find((p) => p.id === c.project_id)?.name)
                                    .filter(Boolean)
                                    .join(", ")
                                : "Not connected yet"}
                            </small>
                          </div>
                          <span className={styles.health} data-state={a.access_status}>
                            {a.access_status}
                            <small>{a.last_used_at ? relativeTime(a.last_used_at) : "Never used"}</small>
                          </span>
                        </header>
                        <div
                          className={styles.spark}
                          role="img"
                          aria-label={`${buckets.reduce((sum, count) => sum + count, 0)} recorded events in the last 7 days`}
                        >
                          {buckets.map((count, i) => (
                            <span key={i} style={{ height: `${Math.max(12, (count / peak) * 100)}%` }} />
                          ))}
                        </div>
                        <p className={styles.sparkLabel}>
                          <span>Activity, 7 days</span>
                          <span>{buckets.reduce((sum, count) => sum + count, 0)} events</span>
                        </p>
                        <ul className={styles.chips} aria-label={`Scope for ${a.name}`}>
                          {chips.map((chip) => (
                            <li key={chip}>{chip}</li>
                          ))}
                        </ul>
                        <p className={styles.cardLast}>
                          {n
                            ? `Waiting on you: ${n} approval${n === 1 ? "" : "s"} to review.`
                            : a.last_used_at
                              ? `Last used ${relativeTime(a.last_used_at)}.`
                              : "Never used. Open MCP setup to connect it."}
                        </p>
                        <div className={styles.cardActions}>
                          <button type="button" className="button primary" disabled={!!key} onClick={open}>
                            {n ? "Review" : "Open"}
                          </button>
                          {a.state !== "revoked" && (
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => changeAgent(a.state === "active" ? "suspend" : "resume", a)}
                            >
                              {a.state === "active" ? "Suspend" : "Resume"}
                            </button>
                          )}
                          {a.state !== "revoked" && (
                            <button
                              type="button"
                              className="button ghost danger-text"
                              onClick={() => changeAgent("revoke", a)}
                            >
                              Revoke
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {agentLimit != null && agentsUsed < agentLimit && (
                    <article className={styles.freeSlot}>
                      <h2>
                        {agentLimit - agentsUsed} free slot{agentLimit - agentsUsed === 1 ? "" : "s"}
                      </h2>
                      <p>
                        {agentsUsed} of {agentLimit} free agents used. Team removes the limit.
                      </p>
                      <div className={styles.cardActions}>
                        <button
                          type="button"
                          className="button secondary"
                          onClick={() => setAddingAgent(true)}
                        >
                          New agent
                        </button>
                        <Link href="/dashboard/billing" className="button ghost">
                          Upgrade
                        </Link>
                      </div>
                    </article>
                  )}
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
                          <td>{a.access_status}</td>
                          <td>{(fleet?.connections ?? data.connections).filter((c) => c.agent_id === a.id).length}</td>
                          <td>{waiting.get(a.id) ?? 0}</td>
                          <td>{a.last_used_at ? relativeTime(a.last_used_at) : "Never"}</td>
                          <td>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={!!key}
                              onClick={(event) => {
                                drawerReturn.current = event.currentTarget;
                                select(a.id);
                                setTab("Activity");
                                setDrawerOpen(true);
                              }}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {drawerOpen && (
                <div
                  className={styles.drawerBackdrop}
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget) setDrawerOpen(false);
                  }}
                >
              <section
                key={agent.id}
                className={styles.detail + " " + styles.drawer}
                role="dialog"
                aria-modal="true"
                aria-label={`${agent.name} details`}
              >
                <button
                  ref={drawerClose}
                  type="button"
                  className={styles.drawerClose}
                  aria-label={`Close ${agent.name} details`}
                  onClick={() => setDrawerOpen(false)}
                >
                  <X aria-hidden="true" />
                </button>

                <header>
                  <div className={styles.identity}>
                    <AgentMark id={agent.id} size={40} />
                    <div>
                      <h2>
                        {agent.name} <span data-state={agent.access_status}>{agent.access_status} key</span>
                      </h2>
                      <small>
                        {agent.last_used_at ? "Last used " + relativeTime(agent.last_used_at) : "Never used"}{" "}
                        ·{" "}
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
                    {sessions.length > 0 && <section className={styles.sessions}>
                      <div className={styles.connectionHeading}>
                        <strong>Connected sessions · {sessions.length}</strong>
                        <button className="button secondary" onClick={() => void changeAgent("suspend")}>End all &amp; suspend</button>
                      </div>
                      {sessions.map(s => <p key={s.id}><code>{s.id.slice(0,8)}</code> · Started {new Date(s.started_at).toLocaleString()} · Last check-in {new Date(s.seen_at).toLocaleTimeString()}{" "}
                        <button className="button secondary" onClick={async () => {
                          if (await ask({title: "End session for " + agent.name + "?", description: "This stops this MCP session across projects at its next check-in. The key can reconnect. To prevent reconnection, suspend the agent.", action: "End session", tone: "warning"}))
                            await send("end_session", {session:s.id});
                        }}>End session</button>
                      </p>)}
                    </section>}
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
                    <Thread
                      data={{ ...data, requests, environments, grants, events }}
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
                <ReceiptList receipts={approvals.receipts.filter((r) => r.agent_id ? r.agent_id === agent.id : r.agent === agent.name)} />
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
              </section>
                </div>
              )}
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}
