import { api } from "@/lib/api";
export type Item = { id: string; name: string; org_id: string };
export type Agent = Item & {
  state: string;
  access_status: string;
  expires_at: string | null;
  last_used_at: string | null;
};
export type Dashboard = {
  sessions?: {id:string; agent_id:string; started_at:string; seen_at:string}[];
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
  // agent_limit is null when agents are unlimited (paid or self-hosted).
  orgs: (Item & { agent_limit?: number | null; agents_used?: number })[];
  agents: Agent[];
  environments: (Item & { project_id: string; project: string; is_production: boolean })[];
  requests: {
    id: string;
    agent_id: string;
    action: string;
    environment_id?: string;
    capability?: string;
    resource?: string;
    reason: string;
    expires_at: string;
  }[];
  events: {
    id: string;
    agent_id: string;
    action: string;
    actor_id?: string;
    target: string;
    created_at: string;
  }[];
};

export async function load() {
  const d = await api<Dashboard>("/agents", { cache: "no-store" });
  if (
    ![
      d?.orgs,
      d?.projects,
      d?.connections,
      d?.requests,
      d?.events,
      d?.agents,
      d?.environments,
    ].every(Array.isArray)
  )
    throw new Error("Invalid agent dashboard response.");
  return d;
}
