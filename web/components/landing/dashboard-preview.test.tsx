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

test("the hero has a static dotted fallback before motion starts", () => {
  const html = renderToStaticMarkup(<DashboardPreview />);
  expect(html).toContain('class="dp-strands"');
  expect(html).toContain('stroke-dasharray=".1 5"');
  expect(html).toContain("<canvas");
  expect(html).not.toContain("data-moving");
});
