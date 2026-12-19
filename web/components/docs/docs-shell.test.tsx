import { describe, expect, test } from "bun:test";
import { headingIdsFor, pickActiveHeadingId, slugifyHeading } from "./docs-shell";

describe("slugifyHeading (existing client rules, unchanged)", () => {
  test("lowercases and collapses punctuation runs to single hyphens", () => {
    expect(slugifyHeading("What's next")).toBe("what-s-next");
    expect(slugifyHeading("Domains and HTTPS")).toBe("domains-and-https");
    expect(slugifyHeading("Which one do I want?")).toBe("which-one-do-i-want");
  });

  test("strips non-ASCII letters, collapsing distinct headings", () => {
    expect(slugifyHeading("Café déjà")).toBe("caf-d-j");
    expect(slugifyHeading("!!!")).toBe("");
  });
});

describe("headingIdsFor", () => {
  test("dedupes duplicate headings with -1, -2 suffixes", () => {
    const ids = headingIdsFor([
      { id: "", text: "Install" },
      { id: "", text: "Install" },
      { id: "", text: "Install" },
    ]);
    expect(ids).toEqual(["install", "install-1", "install-2"]);
  });

  test("dedupes headings that collapse to the same slug", () => {
    const ids = headingIdsFor([
      { id: "", text: "Café" },
      { id: "", text: "Caf" },
    ]);
    expect(ids).toEqual(["caf", "caf-1"]);
  });

  test("falls back to a generated id when the slug is empty", () => {
    const ids = headingIdsFor([
      { id: "", text: "!!!" },
      { id: "", text: "???" },
    ]);
    expect(ids).toEqual(["heading", "heading-1"]);
    expect(ids.every((id) => id.length > 0)).toBe(true);
  });

  test("preserves an existing id and dedupes id-less headings against it", () => {
    const ids = headingIdsFor([
      { id: "install", text: "Install" },
      { id: "", text: "Install" },
    ]);
    expect(ids).toEqual(["install", "install-1"]);
  });
});

describe("pickActiveHeadingId", () => {
  const heads = [
    { id: "a", top: -50 },
    { id: "b", top: 120 },
    { id: "c", top: 400 },
  ];

  test("picks the last heading at or above the band line (25% of 800 = 200)", () => {
    expect(pickActiveHeadingId(heads, 800, false)).toBe("b");
  });

  test("picks the last heading at page bottom even if it never entered the band", () => {
    expect(pickActiveHeadingId([{ id: "a", top: 300 }, { id: "c", top: 600 }], 800, true)).toBe("c");
  });

  test("returns empty when no heading has reached the line, or there are none", () => {
    expect(pickActiveHeadingId([{ id: "a", top: 300 }], 800, false)).toBe("");
    expect(pickActiveHeadingId([], 800, false)).toBe("");
    expect(pickActiveHeadingId([], 800, true)).toBe("");
  });
});
