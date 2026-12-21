import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Overview from "./overview";

const noop = () => {};

const projects = [
  { ID: "p1", Name: "acme-api", Description: "Production API", Environments: 3 },
  { ID: "p2", Name: "shop", Description: "", Environments: 1 },
];

const events = [
  { action: "secret.write", target_type: "environment", target_id: "env-12345678", actor: "ada@example.com", created_at: new Date().toISOString() },
];

describe("overview", () => {
  test("shows the stat row, activity feed and compact project list", () => {
    const html = renderToStaticMarkup(
      <Overview name="Ada" canCreate loading={false} projects={projects} secretCount={42} events={events} onNewProject={noop} onOpenProject={noop} />,
    );
    expect(html).toContain("Total projects");
    expect(html).toContain("Secrets");
    expect(html).toContain("Last active");
    expect(html).toContain("42");
    expect(html).toContain("acme-api");
    expect(html).toContain("Updated secrets");
    expect(html).toContain("Recent activity");
    expect(html).not.toContain("Every project in this workspace");
  });

  test("empty workspace shows the call to action, not an empty library", () => {
    const html = renderToStaticMarkup(
      <Overview name="Ada" canCreate loading={false} projects={[]} secretCount={0} events={[]} onNewProject={noop} onOpenProject={noop} />,
    );
    expect(html).toContain("No projects yet");
    expect(html).toContain("New project");
  });
});

test("a failed project list never invites setup or shows a zero total", () => {
  const html = renderToStaticMarkup(<Overview name="Ada" canCreate loading={false}
    projectError="projects unavailable" retryProjects={noop} projects={[]} secretCount={null}
    events={null} onNewProject={noop} onOpenProject={noop}/>);
  expect(html).toContain("projects unavailable");
  expect(html).toContain("Retry");
  expect(html).not.toContain("No projects yet");
  expect(html).not.toContain("<dd>0");
});
