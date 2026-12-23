import { describe, expect, test } from "bun:test";
import { navGroups } from "./sidebar-nav";

const labels = (billing: boolean, admin: boolean, mobile: boolean) =>
  navGroups({ billing, admin, mobile }).flatMap((g) => g.items.map((i) => i.label));

describe("sidebar nav groups", () => {
  test("rail destinations are workspace areas only, no project sections", () => {
    expect(labels(false, true, false)).toEqual([
      "Overview", "Projects", "Agents", "Audit logs", "Settings",
    ]);
    expect(labels(true, false, false)).toEqual([
      "Overview", "Projects", "Agents", "Audit logs", "Settings",
    ]);
  });

  test("mobile drawer lists rail destinations plus administration once", () => {
    const groups = navGroups({ billing: false, admin: true, mobile: true });
    expect(groups.map((g) => g.label)).toEqual(["Workspace", "Administration"]);
    const all = labels(false, true, true);
    expect(all).toEqual([
      "Overview", "Projects", "Agents", "Audit logs", "Settings",
      "Integrations", "Users",
    ]);
    expect(new Set(all).size).toBe(all.length);
  });

  test("no empty Administration group label on desktop", () => {
    const groups = navGroups({ billing: false, admin: false, mobile: false });
    expect(groups.find((g) => g.label === "Administration")).toBeUndefined();
  });
});
