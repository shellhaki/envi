import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import OAuthButtons, { GitHubMark, GoogleMark, OAUTH_PROVIDERS } from "./oauth-buttons";

function markup(github: boolean, next = "") {
  return renderToStaticMarkup(<OAuthButtons github={github} next={next} />);
}

describe("oauth providers", () => {
  test("only Google is still a placeholder", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.id)).toEqual(["google"]);
  });

  test("Google keeps its coming-soon title", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.title)).toEqual(["Google sign-in is coming soon"]);
  });
});

describe("oauth buttons markup", () => {
  test("GitHub links to the start route when it is on", () => {
    const html = markup(true, "/dashboard");
    expect(html).toContain('<a class="oauth-button" href="/api/auth/github/start?next=%2Fdashboard"');
    expect(html).toContain('aria-label="Continue with GitHub"');
  });

  test("GitHub is a disabled placeholder when it is off", () => {
    const html = markup(false);
    expect(html).not.toContain("<a");
    expect(html).toContain('title="GitHub sign-in is coming soon"');
  });

  test("Google is always a disabled placeholder with no navigation", () => {
    for (const html of [markup(true), markup(false)]) {
      expect(html).toContain('title="Google sign-in is coming soon"');
      expect(html).toContain('aria-label="Continue with Google"');
    }
  });

  test("labels every provider button in full", () => {
    expect(markup(true)).toContain(">Continue with GitHub<");
    expect(markup(true)).toContain(">Continue with Google<span");
  });

  test("disabled placeholders say coming soon to assistive tech, not only in the title", () => {
    const html = markup(false);
    expect(html).toContain('aria-describedby="github-coming-soon"');
    expect(html).toContain('id="github-coming-soon"');
    expect(html).toContain('aria-describedby="google-coming-soon"');
    expect(html).toContain('id="google-coming-soon"');
    expect(html.split("(coming soon)").length - 1).toBe(2);
  });

  test("keeps the marks decorative", () => {
    expect(renderToStaticMarkup(<GitHubMark />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<GoogleMark />)).toContain('aria-hidden="true"');
  });

  test("wraps the buttons in an oauth stack", () => {
    expect(markup(true)).toContain("oauth-stack");
  });
});
