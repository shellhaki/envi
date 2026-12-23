import { describe, expect, test } from "bun:test";
import { summarizeProjects, type Mapping } from "./vercel-projects";

const link = (over: Partial<Mapping>): Mapping => ({
  id: "m1",
  org_id: "o1",
  installation: "i1",
  enabled: true,
  redeploy: false,
  target: "development",
  environment_id: "e1",
  project_id: "p1",
  project: "haki-api",
  synced_at: "2026-12-22T10:00:00Z",
  deployment_id: null,
  error: null,
  pending: false,
  alternatives: [],
  conflict_key: null,
  team_slug: "haki",
  environment: "development",
  secret_count: 3,
  history: [],
  ...over,
});

describe("summarizeProjects", () => {
  test("groups mappings by project with env order, secrets, last sync, worst status", () => {
    const [summary] = summarizeProjects([
      link({ id: "a", target: "production", secret_count: 5, synced_at: "2026-12-22T12:00:00Z" }),
      link({ id: "b", target: "development", secret_count: 3, pending: true }),
      link({ id: "c", target: "preview", secret_count: 4, error: "conflict" }),
    ]);
    expect(summary.project).toBe("haki-api");
    expect(summary.environments.map((m) => m.target)).toEqual(["development", "preview", "production"]);
    expect(summary.secretCount).toBe(12);
    expect(summary.lastSyncedAt).toBe("2026-12-22T12:00:00Z");
    expect(summary.status).toBe("Needs review");
  });

  test("separate projects stay separate, sync off when nothing enabled", () => {
    const summaries = summarizeProjects([
      link({}),
      link({ id: "x", project_id: "p2", project: "site", enabled: false, synced_at: null }),
    ]);
    expect(summaries.map((s) => s.project)).toEqual(["haki-api", "site"]);
    expect(summaries[1].status).toBe("Sync off");
    expect(summaries[1].lastSyncedAt).toBeNull();
  });
});
