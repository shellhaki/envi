import { describe, expect, test } from "bun:test";
import { navGroups } from "./sidebar-nav";

const labels = (billing: boolean, admin: boolean, mobile: boolean) =>
  navGroups({ billing, admin, mobile }).flatMap((g) => g.items.map((i) => i.label));

describe("sidebar nav groups", () => {
  test("desktop sidebar does not repeat rail destinations", () => {
    // Rail carries Overview/Projects/Secrets/Agents/Integrations/Audit log;
    // horizontal project tabs carry Secrets/Access/Audit log/Insights.
    expect(labels(false, true, false)).toEqual(["Projects", "Users"]);
    expect(labels(true, false, false)).toEqual(["Projects", "Billing"]);
    expect(labels(false, false, false)).toEqual(["Projects"]);
  });

  test("mobile drawer lists every destination once, grouped", () => {
    const groups = navGroups({ billing: false, admin: true, mobile: true });
    expect(groups.map((g) => g.label)).toEqual(["Workspace", "Project", "Administration"]);
    const all = labels(false, true, true);
    expect(all).toEqual([
      "Overview", "Projects", "Integrations", "Agents",
      "Secrets", "Access", "Audit log", "Insights",
      "Users",
    ]);
    expect(new Set(all).size).toBe(all.length);
  });

  test("no empty Administration group label", () => {
    for (const mobile of [false, true]) {
      const groups = navGroups({ billing: false, admin: false, mobile });
      expect(groups.find((g) => g.label === "Administration")).toBeUndefined();
    }
  });
});
