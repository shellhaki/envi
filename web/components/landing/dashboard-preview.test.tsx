import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import DashboardPreview from "./dashboard-preview";

test("the homepage preview masks every sample value", () => {
  const preview = renderToStaticMarkup(<DashboardPreview />);
  expect(preview).toContain("REDIS_URL");
  expect(preview).not.toContain("redis://");
  expect(preview.match(/class="val">•+/g)?.length).toBe(7);
  expect(preview).toContain('aria-hidden="true"');
});

test("the preview mirrors the current dashboard shell", () => {
  const preview = renderToStaticMarkup(<DashboardPreview />);
  // Expandable icon rail with the account at its foot, avatar in the topbar too.
  for (const label of ["Overview", "Projects", "Agents", "Audit logs", "Settings"]) {
    expect(preview).toContain(`dp-rail-label">${label}<`);
  }
  expect(preview).toContain("dp-rail-account");
  expect(preview).toContain("dp-topbar");
  // Project page: mock project, default environment picker, horizontal tabs in order.
  expect(preview).toContain("<strong>mock</strong>");
  expect(preview).toContain("dp-picker");
  expect(preview).toContain(">default<");
  const tabs = [...preview.matchAll(/dp-ptabs[\s\S]*?<\/nav>/g)][0][0];
  expect([...tabs.matchAll(/>(Secrets|Access|Audit log|Insights|Settings|Agents)</g)].map((m) => m[1]))
    .toEqual(["Secrets", "Access", "Audit log", "Insights", "Settings", "Agents"]);
  expect(preview).toContain('class="active">Secrets<');
});

test("the hero has a static dotted fallback before motion starts", () => {
  const html = renderToStaticMarkup(<DashboardPreview />);
  expect(html).toContain('class="dp-strands"');
  expect(html).toContain('stroke-dasharray=".1 5"');
  expect(html).toContain("<canvas");
  expect(html).not.toContain("data-moving");
});
