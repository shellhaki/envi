import { describe, expect, test } from "bun:test";
import { filterAgents, sparkline, waitingFor } from "./fleet";
import type { Agent } from "./model";

const agent = (id: string, name: string, state: string): Agent => ({
  id, name, state, org_id: "org", access_status: state, expires_at: null, last_used_at: null,
});
const agents = [agent("1", "coder", "active"), agent("2", "reviewer", "suspended"), agent("3", "deployer", "active")];
const waiting = new Map([["1", 2], ["3", 0]]);

describe("agents fleet", () => {
  test("filters by status, waiting and search", () => {
    expect(filterAgents(agents, "", "all", waiting).map((a) => a.id)).toEqual(["1", "2", "3"]);
    expect(filterAgents(agents, "", "active", waiting).map((a) => a.id)).toEqual(["1", "3"]);
    expect(filterAgents(agents, "", "suspended", waiting).map((a) => a.id)).toEqual(["2"]);
    expect(filterAgents(agents, "", "waiting", waiting).map((a) => a.id)).toEqual(["1"]);
    expect(filterAgents(agents, "DEP", "all", waiting).map((a) => a.id)).toEqual(["3"]);
    expect(filterAgents(agents, "zzz", "all", waiting)).toEqual([]);
  });

  test("sparkline buckets the last 7 days, oldest first, ignoring older and invalid", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    const events = [
      { created_at: "2026-12-22T11:00:00Z" },
      { created_at: "2026-12-22T01:00:00Z" },
      { created_at: "2026-12-16T12:00:00Z" },
      { created_at: "2026-12-15T11:59:00Z" },
      { created_at: "not-a-date" },
    ];
    expect(sparkline(events, now)).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(sparkline([], now)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  test("waiting counts merge dashboard requests and environment cards by agent", () => {
    const counts = waitingFor(
      agents,
      [{ agent_id: "1" }, { agent_id: "1" }, { agent_id: "9" }],
      [{ agent: "coder" }, { agent: "deployer" }, { agent: "ghost" }],
    );
    expect(counts.get("1")).toBe(3);
    expect(counts.get("2")).toBe(0);
    expect(counts.get("3")).toBe(1);
  });
});
