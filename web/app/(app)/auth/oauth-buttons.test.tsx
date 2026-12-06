import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import OAuthButtons, { GitHubMark, GoogleMark, OAUTH_PROVIDERS } from "./oauth-buttons";

function markup() {
  return renderToStaticMarkup(<OAuthButtons />);
}

describe("oauth providers", () => {
  test("holds GitHub then Google", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.id)).toEqual(["github", "google"]);
  });

  test("uses the exact button label", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.label)).toEqual(["Continue with GitHub", "Continue with Google"]);
  });

  test("titles say sign-in is coming soon", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.title)).toEqual(["GitHub sign-in is coming soon", "Google sign-in is coming soon"]);
  });
});

describe("oauth buttons markup", () => {
  test("renders two disabled placeholder buttons with no navigation", () => {
    const html = markup();
    expect(html.match(/<button/g)?.length).toBe(2);
    expect(html.match(/disabled=""/g)?.length).toBe(2);
    expect(html).not.toContain("<a");
    expect(html).not.toContain("href");
  });

  test("shows only icons, naming each provider for screen readers", () => {
    expect(markup()).toContain('aria-label="Continue with GitHub"');
    expect(markup()).toContain('aria-label="Continue with Google"');
    expect(markup()).not.toContain(">Continue with");
    expect(markup()).not.toContain("Soon<");
  });

  test("keeps the marks decorative", () => {
    expect(renderToStaticMarkup(<GitHubMark />)).toContain('aria-hidden="true"');
    expect(renderToStaticMarkup(<GoogleMark />)).toContain('aria-hidden="true"');
  });

  test("wraps the buttons in an oauth stack", () => {
    expect(markup()).toContain("oauth-stack");
  });
});
