import type { Agent, Dashboard } from "./model";

export type FleetFilter = "all" | "active" | "suspended" | "waiting";

export function filterAgents(
  agents: Agent[],
  search: string,
  filter: FleetFilter,
  waiting: Map<string, number>,
) {
  const query = search.trim().toLowerCase();
  return agents.filter(
    (a) =>
      (!query || a.name.toLowerCase().includes(query)) &&
      (filter === "all" ||
        (filter === "waiting" ? (waiting.get(a.id) ?? 0) > 0 : a.access_status === filter)),
  );
}

// Pending work per agent: access requests and commands waiting for approval.
export function waitingFor(
  agents: Agent[],
  requests: { agent_id: string }[],
  commands: { agent_id: string }[],
) {
  const counts = new Map(agents.map((a) => [a.id, 0]));
  for (const { agent_id: id } of [...requests, ...commands])
    if (counts.has(id)) counts.set(id, counts.get(id)! + 1);
  return counts;
}

// A shared agent can have pending approvals in several projects. Keep only this project's.
export function projectFleet(data: Dashboard, projectId: string) {
  const project = data.projects.find(p => p.id === projectId);
  const environments = data.environments.filter(e => e.project_id === projectId);
  const envIds = new Set(environments.map(e => e.id));
  const connections = data.connections.filter(c => c.project_id === projectId);
  const ids = new Set(connections.map(c => c.agent_id));
  const agents = data.agents.filter(a => a.org_id === project?.org_id && ids.has(a.id));
  const requests = data.requests.filter(r => ids.has(r.agent_id) && r.environment_id && envIds.has(r.environment_id));
  return { project, agents, connections, environments, requests };
}
