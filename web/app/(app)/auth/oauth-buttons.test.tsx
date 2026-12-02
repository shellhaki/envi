import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import OAuthButtons, { GitHubMark, OAUTH_PROVIDERS } from "./oauth-buttons";

function markup() {
  return renderToStaticMarkup(<OAuthButtons />);
}

describe("oauth providers", () => {
  test("holds only GitHub", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.id)).toEqual(["github"]);
  });

  test("uses the exact button label", () => {
    expect(OAUTH_PROVIDERS.map((p) => p.label)).toEqual(["Continue with GitHub"]);
  });

  test("title says sign-in is coming soon", () => {
    expect(OAUTH_PROVIDERS[0].title).toBe("GitHub sign-in is coming soon");
  });
});

describe("oauth buttons markup", () => {
  test("renders one disabled placeholder button with no navigation", () => {
    const html = markup();
    expect(html.match(/<button/g)?.length).toBe(1);
    expect(html.match(/disabled/g)?.length).toBe(1);
    expect(html).not.toContain("<a");
    expect(html).not.toContain("href");
  });

  test("names the provider", () => {
    expect(markup()).toContain("Continue with GitHub");
  });

  test("badges the button as Soon", () => {
    expect(markup().match(/Soon/g)?.length).toBe(1);
  });

  test("keeps the mark decorative", () => {
    expect(renderToStaticMarkup(<GitHubMark />)).toContain('aria-hidden="true"');
  });

  test("wraps the button in an oauth stack", () => {
    expect(markup()).toContain("oauth-stack");
  });
});
