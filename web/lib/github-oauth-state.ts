import { timingSafeEqual } from "node:crypto";

// The GitHub OAuth state is bound to the browser that started sign-in: the
// start route stores it in this httpOnly cookie and the callback route
// refuses any state that does not match. Without the binding, an attacker
// could start a flow with their own GitHub account and trick a victim's
// browser into finishing it (login CSRF), signing the victim in as them.
// Lax, not Strict: the return from GitHub is a cross-site top-level GET,
// which Lax cookies are sent on and Strict cookies are not. The cookie only
// lives as long as the server-side state (ten minutes).
export const oauthStateCookie = "envi_github_oauth_state";
export const oauthStateOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production" && process.env.ENVI_PLAIN_HTTP !== "1",
  path: "/api/auth/github",
  maxAge: 600,
};

// stateFromAuthorizeUrl reads the state the API minted out of the GitHub
// authorize URL it handed back, so the cookie carries exactly that state.
export function stateFromAuthorizeUrl(url: string): string | null {
  try {
    return new URL(url).searchParams.get("state") || null;
  } catch {
    return null;
  }
}

export function oauthStateMatches(cookieValue: string | undefined, state: string | null): boolean {
  if (!cookieValue || !state) return false;
  const expected = Buffer.from(cookieValue);
  const received = Buffer.from(state);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
