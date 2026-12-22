import { describe, expect, test } from "bun:test";
import { oauthStateCookie, oauthStateMatches, oauthStateOptions, stateFromAuthorizeUrl } from "./github-oauth-state";

describe("github oauth state cookie binding", () => {
  test("state is read from the authorize URL the API hands back", () => {
    expect(stateFromAuthorizeUrl("https://github.com/login/oauth/authorize?client_id=x&state=abc123")).toBe("abc123");
    expect(stateFromAuthorizeUrl("https://github.com/login/oauth/authorize?client_id=x")).toBeNull();
    expect(stateFromAuthorizeUrl("not a url")).toBeNull();
  });

  test("callback state must match the cookie this browser was given", () => {
    expect(oauthStateMatches("abc123", "abc123")).toBe(true);
    expect(oauthStateMatches("abc123", "attacker-state")).toBe(false);
    expect(oauthStateMatches(undefined, "abc123")).toBe(false);
    expect(oauthStateMatches("abc123", null)).toBe(false);
    expect(oauthStateMatches("", "")).toBe(false);
  });

  test("cookie is httpOnly, Lax for the top-level return, and short-lived", () => {
    expect(oauthStateCookie).toBe("envi_github_oauth_state");
    expect(oauthStateOptions.httpOnly).toBe(true);
    expect(oauthStateOptions.sameSite).toBe("lax");
    expect(oauthStateOptions.path).toBe("/api/auth/github");
    expect(oauthStateOptions.maxAge).toBe(600);
  });
});
