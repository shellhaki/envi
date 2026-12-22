import type { Agent } from "./model";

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
        (filter === "waiting" ? (waiting.get(a.id) ?? 0) > 0 : a.state === filter)),
  );
}

// Seven daily buckets of recorded activity, oldest first, ending today.
export function sparkline(events: { created_at: string }[], now = Date.now()) {
  const buckets = [0, 0, 0, 0, 0, 0, 0];
  const day = 86400000;
  for (const event of events) {
    const at = Date.parse(event.created_at);
    if (!Number.isFinite(at)) continue;
    const age = Math.floor((now - at) / day);
    if (age >= 0 && age < 7) buckets[6 - age] += 1;
  }
  return buckets;
}

// Pending work per agent: dashboard requests carry the agent id, while
// environment approval cards (task, proxy, minted) carry the agent name.
export function waitingFor(
  agents: Agent[],
  requests: { agent_id: string }[],
  cards: { agent: string }[],
) {
  const counts = new Map(agents.map((a) => [a.id, 0]));
  const byName = new Map(agents.map((a) => [a.name, a.id]));
  for (const request of requests)
    if (counts.has(request.agent_id)) counts.set(request.agent_id, counts.get(request.agent_id)! + 1);
  for (const card of cards) {
    const id = byName.get(card.agent);
    if (id) counts.set(id, counts.get(id)! + 1);
  }
  return counts;
}
