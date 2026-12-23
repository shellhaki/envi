import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Overview, { type Totals } from "./overview";

const noop = () => {};

const projects = [
  { ID: "p1", Name: "acme-api", Description: "Production API", Environments: 3 },
  { ID: "p2", Name: "shop", Description: "", Environments: 1 },
];

const events = [
  { action: "secret.write", target_type: "environment", target_id: "env-12345678", actor: "ada@example.com", created_at: new Date().toISOString() },
];

describe("overview", () => {
  test("shows the projects and recent activity", () => {
    const html = renderToStaticMarkup(
      <Overview canCreate loading={false} projects={projects} events={events} onNewProject={noop} onOpenProject={noop} />,
    );
    expect(html).toContain("acme-api");
    expect(html).toContain("Updated secrets");
    expect(html).toContain("Recent activity");
    expect(html).toContain("ada@example.com");
    expect(html).not.toContain("env-1234");
  });

  test("empty workspace shows the call to action, not an empty library", () => {
    const html = renderToStaticMarkup(
      <Overview canCreate loading={false} projects={[]} events={[]} onNewProject={noop} onOpenProject={noop} />,
    );
    expect(html).toContain("No projects yet");
    expect(html).toContain("New project");
  });
});

test("a failed project list never invites setup", () => {
  const html = renderToStaticMarkup(<Overview canCreate loading={false}
    projectError="projects unavailable" retryProjects={noop} projects={[]}
    events={null} onNewProject={noop} onOpenProject={noop}/>);
  expect(html).toContain("projects unavailable");
  expect(html).toContain("Retry");
  expect(html).not.toContain("No projects yet");
});

describe("overview figures", () => {
  const render = (totals: Totals) => renderToStaticMarkup(<Overview totals={totals} canCreate loading={false}
    projects={projects} events={events} onNewProject={noop} onOpenProject={noop} />);

  test("shows secrets, keys and the plan", () => {
    const html = render({ counts: { secrets: 1240, keys: 31 }, plan: "Team", hasPlan: true });
    for (const text of ["1,240", "31", "Team", "/dashboard/billing"]) expect(html).toContain(text);
  });
  test("a self-hosted server has no plan", () => {
    expect(render({ counts: { secrets: 2, keys: 0 }, hasPlan: false })).not.toContain("Plan");
  });
  test("a failed count never reads as zero", () => {
    const html = render({ counts: null, plan: null, hasPlan: true });
    expect(html).toContain("Unavailable");
    expect(html).not.toContain("<dd>0</dd>");
  });
});
