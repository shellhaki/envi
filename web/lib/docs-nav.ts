type DocPage = { slug: string; title: string; description: string; topics: [string, string, string] };
export type DocGroup = { group: string; pages: DocPage[] };

/** Where the main site lives. This app is its own deployable on a docs
 *  subdomain, so links back out are absolute. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://envisecrets.com";

/**
 * Single source of truth for the docs: sidebar order, page headers, and the
 * prev/next footer links all read from here, so an .mdx file only ever holds
 * body content. Every page sits under its product: /secrets/cli.
 */
export const docsNav: DocGroup[] = [
  {
    group: "Envi",
    pages: [
      { slug: "/", title: "Envi docs", description: "Guides for every Envi product, in one place.", topics: ["Secrets", "Authenticator", "Vault"] },
    ],
  },
  {
    group: "Get Started",
    pages: [
      { slug: "/secrets", title: "Introduction", description: "Manage encrypted secrets across projects, from local development to deployment.", topics: ["Install the CLI", "First project", "Share access"] },
      { slug: "/secrets/installation", title: "Installation", description: "Install the Envi CLI on macOS, Linux, Windows or Termux and verify your setup.", topics: ["Install", "Verify", "Update"] },
      { slug: "/secrets/quickstart", title: "Quickstart", description: "Sign in, link your first project and push a local .env file to Envi.", topics: ["Sign in", "Link a project", "Push secrets"] },
    ],
  },
  {
    group: "Concepts",
    pages: [
      { slug: "/secrets/concepts/projects-and-environments", title: "Projects & Environments", description: "Organize your secrets by project and keep development and production separate.", topics: ["Environments", "Local projects", "Production"] },
      { slug: "/secrets/concepts/secrets-and-encryption", title: "Secrets & Encryption", description: "Learn how Envi protects stored values, keeps previous versions and records reads.", topics: ["Encryption", "Versions", "Audit log"] },
      { slug: "/secrets/concepts/client-side-encryption", title: "Client-Side Encryption", description: "See which values stay on your device and what Envi can still see.", topics: ["Local keys", "Server visibility", "Limitations"] },
      { slug: "/secrets/concepts/access-and-permissions", title: "Access & Permissions", description: "Choose who can read, write or manage secrets and review production access.", topics: ["Project roles", "Service tokens", "Access checks"] },
      { slug: "/secrets/concepts/key-value-store", title: "Key-Value Store", description: "Store application data at runtime and decide when to use a secret instead.", topics: ["Runtime data", "Encryption", "API access"] },
    ],
  },
  {
    group: "Guides",
    pages: [
      { slug: "/secrets/cli", title: "CLI Reference", description: "Find commands for working with projects, secrets and deployments in your terminal.", topics: ["Authenticate", "Manage secrets", "Deploy"] },
      { slug: "/secrets/web-dashboard", title: "Web Dashboard", description: "Switch environments, manage secrets and review requests from your workspace.", topics: ["Projects", "Secrets", "Activity"] },
      { slug: "/secrets/vercel", title: "Vercel", description: "Import projects and variables, then sync secrets and redeploy by environment.", topics: ["Connect a team", "Import variables", "Sync changes"] },
      { slug: "/secrets/cloudflare-workers", title: "Cloudflare Workers", description: "Push secrets to a Worker and run Wrangler locally without a .dev.vars file.", topics: ["Worker secrets", "Local testing", "Deployment"] },
      { slug: "/secrets/docker", title: "Docker", description: "Run the same image in every environment without baking secrets into it.", topics: ["Configuration", "Entrypoint", "Deployment"] },
      { slug: "/secrets/agents", title: "Agents", description: "Connect a coding agent through MCP and control which projects and secrets it can use.", topics: ["Connect via MCP", "Review requests", "Run tasks"] },
      { slug: "/secrets/ci-service-tokens", title: "Service Tokens & CI/CD", description: "Give a pipeline access to one environment without using a personal login.", topics: ["Create a token", "CI workflows", "API access"] },
      { slug: "/secrets/invitations", title: "Invitations", description: "Invite collaborators to a project, choose their permissions and set access deadlines.", topics: ["Invite by email", "Set expiry", "Accept via CLI"] },
    ],
  },
  {
    group: "Self-Hosting",
    pages: [
      { slug: "/secrets/self-hosting", title: "Install an instance", description: "Set up your own Envi server and connect it to a domain over HTTPS.", topics: ["Requirements", "Installation", "Domains"] },
      { slug: "/secrets/self-hosting/users", title: "Users and passwords", description: "Manage users, assign projects and reset passwords on your own instance.", topics: ["Add users", "Project access", "Passwords"] },
      { slug: "/secrets/self-hosting/cli", title: "Connect the CLI", description: "Point the Envi CLI and your deployment pipelines at your own server.", topics: ["Local setup", "Remote login", "Containers"] },
      { slug: "/secrets/self-hosting/operations", title: "Run the instance", description: "Keep a self-hosted Envi instance running and recover from a backup.", topics: ["Backups", "Restore data", "Updates"] },
    ],
  },
];

const flatDocs: DocPage[] = docsNav.flatMap((g) => g.pages);

export function findDoc(pathname: string) {
  // Pages are built at /docs/secrets/cli but served at docs.envisecrets.com/secrets/cli, so accept both.
  // Trailing slashes would otherwise miss every lookup.
  const path = pathname.replace(/^\/docs(?=\/|$)/, "") || "/";
  const slug = path !== "/" && path.endsWith("/") ? path.slice(0, -1) : path;
  const index = flatDocs.findIndex((p) => p.slug === slug);
  if (index === -1) return null;
  return {
    page: flatDocs[index],
    prev: index > 0 ? flatDocs[index - 1] : null,
    next: index < flatDocs.length - 1 ? flatDocs[index + 1] : null,
  };
}
