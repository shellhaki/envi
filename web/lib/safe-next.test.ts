import { describe, expect, test } from "bun:test";
import { parseSafeNext, safeNext } from "./safe-next";

const hostile = [
  "//evil.com",
  "///evil.com",
  "/\\evil.com",
  "/\\/evil.com",
  "javascript:alert(1)",
  "/%2f%2fevil.com",
  " /dashboard",
  "",
];

describe("safeNext hostile values fall back", () => {
  for (const value of hostile) {
    test(JSON.stringify(value), () => {
      expect(safeNext(value)).toBe("/dashboard");
      expect(parseSafeNext(value)).toBeUndefined();
    });
  }
  test("more hostile shapes", () => {
    for (const value of ["https://evil.com", "\\evil.com", "/%5cevil.com", "/dashboard\n", "/\tdashboard", "/%00/dashboard"]) {
      expect(safeNext(value)).toBe("/dashboard");
    }
    expect(safeNext(null)).toBe("/dashboard");
    expect(safeNext(undefined)).toBe("/dashboard");
    expect(parseSafeNext(null)).toBeUndefined();
  });
  test("custom fallback", () => {
    expect(safeNext("//evil.com", "/auth")).toBe("/auth");
  });
});

describe("safeNext keeps same-origin paths", () => {
  test("preserves pathname, search and hash", () => {
    expect(safeNext("/dashboard?x=1#y")).toBe("/dashboard?x=1#y");
    expect(parseSafeNext("/dashboard?x=1#y")).toBe("/dashboard?x=1#y");
  });
  test("keeps plain paths", () => {
    expect(safeNext("/dashboard")).toBe("/dashboard");
    expect(safeNext("/secure-account")).toBe("/secure-account");
    expect(safeNext("/settings?tab=security")).toBe("/settings?tab=security");
  });
});
