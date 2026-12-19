// The GitHub button on the sign-in page. It links to our start route, which asks
// the API for a one-time GitHub page and redirects there. Google has no route
// yet, so it stays a disabled placeholder.
export const OAUTH_PROVIDERS = [
  { id: "google", label: "Continue with Google", title: "Google sign-in is coming soon" },
] as const;

export type OAuthProviderId = "github" | (typeof OAUTH_PROVIDERS)[number]["id"];

// The GitHub mark, for the sign-in button.
export function GitHubMark() {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" /></svg>;
}

// The Google "G" in its four colours, for the sign-in button.
export function GoogleMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81Z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24Z" />
    <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.11Z" />
    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.28 6.6l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77Z" />
  </svg>;
}

// Provider buttons stack full-width with labels, one per row: the first tap
// is the one people take, and an icon alone never says which account it is.
export default function OAuthButtons({ github, next = "" }: { github: boolean; next?: string }) {
  const start = `/api/auth/github/start${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  return (
    <div className="oauth-stack">
      {github ? (
        <a key="github" className="oauth-button" href={start} aria-label="Continue with GitHub">
          <GitHubMark />Continue with GitHub
        </a>
      ) : (
        <button key="github" type="button" className="oauth-button" disabled title="GitHub sign-in is coming soon" aria-label="Continue with GitHub" aria-describedby="github-coming-soon">
          <GitHubMark />Continue with GitHub<span id="github-coming-soon" className="sr-only">(coming soon)</span>
        </button>
      )}
      {OAUTH_PROVIDERS.map(({ id, label, title }) => {
        const Mark = id === "google" ? GoogleMark : GitHubMark;
        return <button key={id} type="button" className="oauth-button" disabled title={title} aria-label={label} aria-describedby={`${id}-coming-soon`}>
          <Mark />{label}<span id={`${id}-coming-soon`} className="sr-only">(coming soon)</span>
        </button>;
      })}
    </div>
  );
}
