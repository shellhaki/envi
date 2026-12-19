import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import LocalProjectPanel from "./local-project";

describe("local project panel", () => {
  test("explains key-only storage and gives the CLI commands, with no secrets table", () => {
    const html = renderToStaticMarkup(<LocalProjectPanel projectName="acme-api" />);
    expect(html).toContain("Local .env project");
    expect(html).toContain("never live in Envi");
    expect(html).toContain("envi init --project acme-api");
    expect(html).toContain("envi encrypt");
    expect(html).toContain("envi run --file .env --");
    expect(html).toContain("Stored in Envi, sealed");
    expect(html).not.toContain("Add secrets");
  });
});
