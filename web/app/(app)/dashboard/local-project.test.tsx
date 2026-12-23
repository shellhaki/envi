import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import LocalProjectPanel from "./local-project";

describe("encrypted env files panel", () => {
  test("with a key: explains audited key storage and gives the CLI commands", () => {
    const html = renderToStaticMarkup(
      <LocalProjectPanel projectId="p1" projectName="acme-api" hasFileKey refresh={() => {}} />,
    );
    expect(html).toContain("audit log");
    expect(html).toContain("envi init --project acme-api");
    expect(html).toContain("envi encrypt");
    expect(html).not.toContain("Create encryption key");
  });

  test("without a key: offers to create one on the normal project", () => {
    const html = renderToStaticMarkup(
      <LocalProjectPanel projectId="p1" projectName="acme-api" hasFileKey={false} refresh={() => {}} />,
    );
    expect(html).toContain("Create encryption key");
  });
});
