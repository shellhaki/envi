import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Haki's picker spec: GitHub-style plain text + caret, no border box,
// no filled pill; "Create +" is the first dropdown item.
const css = readFileSync(
  join(process.cwd(), "app/(app)/dashboard/experiment.css"),
  "utf8",
);
const select = readFileSync(
  join(process.cwd(), "components/select.tsx"),
  "utf8",
);

const scopeTriggerRules = css
  .split("\n")
  .filter((line) => line.includes(".scope-select .select-trigger"));

describe("environment picker trigger", () => {
  test("is plain text: transparent fill, no border box, no ember pill", () => {
    const base = scopeTriggerRules.find(
      (line) => !line.includes(":hover") && !line.includes("aria-expanded")
        && !line.includes(":focus"),
    );
    expect(base).toBeDefined();
    expect(base).toContain("background:transparent");
    expect(base).toContain("border:none");
    for (const rule of scopeTriggerRules) {
      expect(rule).not.toContain("255,155,61");
    }
  });

  test("open state adds no box or ring back", () => {
    const open = scopeTriggerRules.find((line) =>
      line.includes('[aria-expanded="true"]'),
    );
    expect(open).toBeDefined();
    expect(open).toContain("border:none");
    expect(open).toContain("box-shadow:none");
  });

  test("Create + renders before the options", () => {
    expect(select.indexOf("select-create")).toBeGreaterThan(-1);
    expect(
      select.indexOf("select-create") < select.indexOf("options.map"),
    ).toBe(true);
  });
});
