import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentLimitBody, AgentUsage } from "./agent-usage";

describe("agent usage", () => {
  test("free plan shows used of limit, with an upgrade link only at the limit", () => {
    const under = renderToStaticMarkup(<AgentUsage used={2} limit={3} />);
    expect(under).toContain("2 of 3 free agents");
    expect(under).not.toContain("/dashboard/billing");

    const at = renderToStaticMarkup(<AgentUsage used={3} limit={3} />);
    expect(at).toContain("3 of 3 free agents");
    expect(at).toContain('href="/dashboard/billing"');
    expect(at).toContain("Upgrade");
  });

  test("over the limit says existing agents keep working", () => {
    const over = renderToStaticMarkup(<AgentUsage used={5} limit={3} />);
    expect(over).toContain("5 agents");
    expect(over).toContain("free plan includes 3");
    expect(over).toContain('href="/dashboard/billing"');
  });

  test("paid and self-hosted (no limit) show no counter", () => {
    expect(renderToStaticMarkup(<AgentUsage used={9} limit={null} />)).toBe("");
    expect(renderToStaticMarkup(<AgentUsage used={9} limit={undefined} />)).toBe("");
  });

  test("limit prompt routes to billing and names the way back under the limit", () => {
    const html = renderToStaticMarkup(<AgentLimitBody used={3} limit={3} onClose={() => {}} />);
    expect(html).toContain("unlimited agents");
    expect(html).toContain('href="/dashboard/billing"');
    expect(html).toContain("revoke or delete");

    const over = renderToStaticMarkup(<AgentLimitBody used={5} limit={3} onClose={() => {}} />);
    expect(over).toContain("Existing agents keep working");
  });
});
