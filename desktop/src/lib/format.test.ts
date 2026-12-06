import { describe, expect, test } from "bun:test";
import { actionKind, actionLabel, compareRows, matches, money } from "./format";

describe("compareRows", () => {
  test("marks names missing somewhere, values that differ, and values that agree", () => {
    const rows = compareRows([{ A: "1", B: "x", C: "same" }, { A: "1", B: "y", C: "same" }, { B: "x", C: "same" }]);
    expect(rows.map((r) => [r.key, r.state])).toEqual([["A", "missing"], ["B", "different"], ["C", "same"]]);
    expect(rows[0].values).toEqual(["1", "1", undefined]);
  });

  test("an empty value is still present", () => {
    expect(compareRows([{ K: "" }, { K: "" }])[0].state).toBe("same");
    expect(compareRows([{ K: "" }, {}])[0].state).toBe("missing");
  });

  test("no environments gives no rows", () => {
    expect(compareRows([])).toEqual([]);
  });
});

describe("matches", () => {
  test("every word must appear, in any order and case", () => {
    expect(matches("Copy from production DATABASE_URL", "data prod")).toBe(true);
    expect(matches("Copy from production DATABASE_URL", "data staging")).toBe(false);
    expect(matches("anything", "  ")).toBe(true);
  });
});

describe("money", () => {
  test("formats minor units per currency", () => {
    expect(money(1999, "USD")).toBe("$19.99");
    expect(money(500000, "NGN")).toBe("₦5,000");
    expect(money(500050, "NGN")).toBe("₦5,000.50");
    expect(money(0, "USD")).toBe("$0.00");
  });
});

describe("actions", () => {
  test("labels and kinds", () => {
    expect(actionLabel("secret.write")).toBe("Updated secrets");
    expect(actionLabel("project.create")).toBe("Project create");
    expect(actionKind("secret.delete")).toBe("delete");
    expect(actionKind("secret.write")).toBe("write");
    expect(actionKind("secret.read")).toBe("read");
  });
});
