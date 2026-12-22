export type NamedItem = { id: string; name: string };
export type Mapping = {
  id: string;
  org_id: string;
  installation: string;
  enabled: boolean;
  redeploy: boolean;
  target: "production" | "preview" | "development";
  environment_id: string;
  project_id: string;
  project: string;
  synced_at: string | null;
  deployment_id: string | null;
  error: string | null;
  pending: boolean;
  alternatives: NamedItem[];
  conflict_key: string | null;
  team_slug: string | null;
  environment: string;
  secret_count: number;
  history: { occurred_at: string; result: string; detail: string }[];
};

export type ProjectSummary = {
  project_id: string;
  project: string;
  team_slug: string | null;
  installation: string;
  environments: Mapping[];
  secretCount: number;
  lastSyncedAt: string | null;
  status: "Needs review" | "Queued" | "Synced" | "Sync off";
};

const ORDER = { development: 0, preview: 1, production: 2 } as const;

export function summarizeProjects(links: Mapping[]): ProjectSummary[] {
  const byProject = new Map<string, Mapping[]>();
  for (const link of links) {
    const group = byProject.get(link.project_id) ?? [];
    group.push(link);
    byProject.set(link.project_id, group);
  }
  return [...byProject.values()].map((group) => {
    const environments = [...group].sort((a, b) => ORDER[a.target] - ORDER[b.target]);
    const first = environments[0];
    const synced = environments.map((m) => m.synced_at).filter(Boolean) as string[];
    return {
      project_id: first.project_id,
      project: first.project,
      team_slug: first.team_slug,
      installation: first.installation,
      environments,
      secretCount: environments.reduce((sum, m) => sum + m.secret_count, 0),
      lastSyncedAt: synced.length ? synced.sort().at(-1)! : null,
      status: environments.some((m) => m.error)
        ? "Needs review"
        : environments.some((m) => m.enabled && m.pending)
          ? "Queued"
          : environments.some((m) => m.enabled)
            ? "Synced"
            : "Sync off",
    };
  });
}
