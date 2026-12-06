import { describe, expect, test } from "bun:test";
import { filterKeys, formatDotenv, keyProblem, parseDotenv, relativeTime } from "./dotenv";

describe("parseDotenv", () => {
  test("reads plain, exported, quoted and commented lines", () => {
    const text = "# top\nA=1\nexport B=two words\nC=\"line\\nbreak\"\nD='single # kept'\nE=x # note\n\nnot a line\n1BAD=x";
    expect(parseDotenv(text)).toEqual({ A: "1", B: "two words", C: "line\nbreak", D: "single # kept", E: "x" });
  });

  test("keeps = inside a value and handles CRLF", () => {
    expect(parseDotenv("URL=postgres://u:p@h/db?sslmode=require\r\nK=v")).toEqual({ URL: "postgres://u:p@h/db?sslmode=require", K: "v" });
  });

  test("empty input gives nothing", () => {
    expect(parseDotenv("")).toEqual({});
  });
});

describe("formatDotenv", () => {
  test("sorts keys and survives a round trip", () => {
    const values = { B: "has \"quotes\"", A: "plain", C: "multi\nline", D: " padded ", E: "" };
    expect(formatDotenv(values).split("\n")[0]).toBe("A=plain");
    expect(parseDotenv(formatDotenv(values))).toEqual(values);
  });
});

describe("filterKeys", () => {
  test("matches anywhere, ignores case, sorts", () => {
    expect(filterKeys({ STRIPE_KEY: "", DATABASE_URL: "", stripe_hook: "" }, " stripe ")).toEqual(["STRIPE_KEY", "stripe_hook"]);
  });

  test("an empty search lists everything", () => {
    expect(filterKeys({ B: "", A: "" }, "")).toEqual(["A", "B"]);
  });
});

describe("relativeTime", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  test("buckets by size", () => {
    expect(relativeTime("2026-12-06T11:59:30Z", now)).toBe("just now");
    expect(relativeTime("2026-12-06T11:55:00Z", now)).toBe("5m ago");
    expect(relativeTime("2026-12-06T09:00:00Z", now)).toBe("3h ago");
    expect(relativeTime("2026-12-01T12:00:00Z", now)).toBe("5d ago");
  });

  test("garbage gives an empty label", () => {
    expect(relativeTime("not a date", now)).toBe("");
  });
});

describe("keyProblem", () => {
  test("accepts normal names and the 256 limit", () => {
    expect(keyProblem("DATABASE_URL")).toBe("");
    expect(keyProblem("K".repeat(256))).toBe("");
  });

  test("rejects empty, too long and forbidden characters", () => {
    expect(keyProblem("")).not.toBe("");
    expect(keyProblem("K".repeat(257))).not.toBe("");
    expect(keyProblem("A=B")).not.toBe("");
    expect(keyProblem("A\nB")).not.toBe("");
  });
});
