import type { ProductId } from "./products";

export type DocPage = { slug: string; title: string; description: string; topics: [string, string, string] };
export type DocGroup = { product: ProductId | null; group: string; pages: DocPage[] };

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
    product: null,
    group: "Envi",
    pages: [
      { slug: "/", title: "How Envi fits together", description: "One account, three products. What each one keeps, and who can read it.", topics: ["One account", "Three products", "Who can read what"] },
    ],
  },
  {
    product: "vault",
    group: "Vault",
    pages: [
      { slug: "/vault", title: "Envi Vault", description: "Keep passwords, cards, notes, contacts and secret phrases that only you can open.", topics: ["Set up", "Master password", "Beta"] },
      { slug: "/vault/install", title: "Install", description: "Add Vault to your phone's home screen or your computer.", topics: ["iPhone", "Android", "Computers"] },
      { slug: "/vault/items", title: "Your items", description: "Add, copy, find and remove what you keep in Vault.", topics: ["Passwords", "Secret phrases", "Trash"] },
      { slug: "/vault/move", title: "Import and backup", description: "Bring items from another app, and keep a locked copy of your own.", topics: ["Import", "Backup", "Export"] },
      { slug: "/vault/devices", title: "Devices and recovery", description: "Add a device, use your recovery key and start over when you have to.", topics: ["New device", "Recovery key", "Start over"] },
    ],
  },
  {
    product: "vault",
    group: "Security",
    pages: [
      { slug: "/vault/security", title: "Security", description: "What we can see, what protects you and what we can't stop.", topics: ["What we see", "Keys", "Limits"] },
    ],
  },
  {
    product: "authenticator",
    group: "Get started",
    pages: [
      { slug: "/authenticator", title: "Envi Authenticator", description: "Sign-in codes on your Mac, your phone and in any browser.", topics: ["What it does", "Mac or web", "Your account"] },
      { slug: "/authenticator/install", title: "Install", description: "Put the app on your Mac, or add the web app to your home screen.", topics: ["Mac", "Phone", "Browser"] },
      { slug: "/authenticator/codes", title: "Add and use codes", description: "Add a site, bring codes from another app and fill them in.", topics: ["Scan or paste", "Import", "Fill"] },
    ],
  },
  {
    product: "authenticator",
    group: "Keep your codes safe",
    pages: [
      { slug: "/authenticator/sync", title: "Sync and recovery", description: "Add a device, and get your codes back when you lose one.", topics: ["Add a device", "Recovery key", "Remove codes"] },
      { slug: "/authenticator/backup", title: "Backup and export", description: "Keep a locked copy in a file, or move to another app.", topics: ["Locked backup", "Restore", "Move away"] },
    ],
  },
  {
    product: "authenticator",
    group: "Security",
    pages: [
      { slug: "/authenticator/security", title: "Security overview", description: "What we protect, what we can see and what we can't stop.", topics: ["What we see", "Threats", "Limits"] },
      { slug: "/authenticator/security/sync", title: "How sync is locked", description: "How codes reach your other devices without us being able to read them.", topics: ["Sync key", "New devices", "Recovery"] },
      { slug: "/authenticator/security/desktop", title: "On your computer", description: "How the desktop app keeps setup keys, and how the browser extension gets a code.", topics: ["Encrypted file", "App lock", "Extension"] },
      { slug: "/authenticator/security/web", title: "In your browser", description: "How the web app keeps codes, and what is weaker than the desktop app.", topics: ["Passkey lock", "Signing in", "Limits"] },
      { slug: "/authenticator/security/phone", title: "On your phone", description: "How the home screen app works today, and what a phone app will add.", topics: ["Home screen", "Offline", "Planned app"] },
    ],
  },
  {
    product: "secrets",
    group: "Get started",
    pages: [
      { slug: "/secrets", title: "Introduction", description: "Manage encrypted secrets across projects, from local development to deployment.", topics: ["Install the CLI", "First project", "Share access"] },
      { slug: "/secrets/installation", title: "Installation", description: "Install the Envi CLI on macOS, Linux, Windows or Termux and verify your setup.", topics: ["Install", "Verify", "Update"] },
      { slug: "/secrets/quickstart", title: "Quickstart", description: "Sign in, link your first project and push a local .env file to Envi.", topics: ["Sign in", "Link a project", "Push secrets"] },
    ],
  },
  {
    product: "secrets",
    group: "Concepts",
    pages: [
      { slug: "/secrets/concepts/projects-and-environments", title: "Projects & Environments", description: "Organize your secrets by project and keep development and production separate.", topics: ["Environments", "Local projects", "Production"] },
      { slug: "/secrets/concepts/key-value-store", title: "Key-Value Store", description: "Store application data at runtime and decide when to use a secret instead.", topics: ["Runtime data", "Encryption", "API access"] },
    ],
  },
  {
    product: "secrets",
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
    product: "secrets",
    group: "Security",
    pages: [
      { slug: "/secrets/security", title: "Security overview", description: "Every layer between your secrets and someone who shouldn't have them.", topics: ["Layers", "What we see", "Limits"] },
      { slug: "/secrets/concepts/secrets-and-encryption", title: "Encryption", description: "Learn how Envi protects stored values, keeps previous versions and records reads.", topics: ["Encryption", "Versions", "Audit log"] },
      { slug: "/secrets/concepts/access-and-permissions", title: "Access & Permissions", description: "Choose who can read, write or manage secrets and review production access.", topics: ["Project roles", "Service tokens", "Access checks"] },
      { slug: "/secrets/concepts/client-side-encryption", title: "Planned: unlocking on your device", description: "A plan, not live yet: move unlocking from our server to your devices.", topics: ["Local keys", "Server visibility", "Limitations"] },
    ],
  },
  {
    product: "secrets",
    group: "Self-hosting",
    pages: [
      { slug: "/secrets/self-hosting", title: "Install an instance", description: "Set up your own Envi server and connect it to a domain over HTTPS.", topics: ["Requirements", "Installation", "Domains"] },
      { slug: "/secrets/self-hosting/users", title: "Users and passwords", description: "Manage users, assign projects and reset passwords on your own instance.", topics: ["Add users", "Project access", "Passwords"] },
      { slug: "/secrets/self-hosting/cli", title: "Connect the CLI", description: "Point the Envi CLI and your deployment pipelines at your own server.", topics: ["Local setup", "Remote login", "Containers"] },
      { slug: "/secrets/self-hosting/operations", title: "Run the instance", description: "Keep a self-hosted Envi instance running and recover from a backup.", topics: ["Backups", "Restore data", "Updates"] },
    ],
  },
];

/** The products that have docs, in the order of the tabs. */
export const DOCS_PRODUCTS: { id: ProductId; name: string; href: string }[] = [
  { id: "vault", name: "Vault", href: "/vault" },
  { id: "authenticator", name: "Authenticator", href: "/authenticator" },
  { id: "secrets", name: "Secrets", href: "/secrets" },
];

export function findDoc(pathname: string) {
  // Pages are built at /docs/secrets/cli but served at docs.envisecrets.com/secrets/cli, so accept both.
  // Trailing slashes would otherwise miss every lookup.
  const path = pathname.replace(/^\/docs(?=\/|$)/, "") || "/";
  const slug = path !== "/" && path.endsWith("/") ? path.slice(0, -1) : path;
  const group = docsNav.find((g) => g.pages.some((p) => p.slug === slug));
  if (!group) return null;
  // Previous and next stay inside one product.
  const pages = docsNav.filter((g) => g.product === group.product).flatMap((g) => g.pages);
  const index = pages.findIndex((p) => p.slug === slug);
  return { group, page: pages[index], prev: pages[index - 1] ?? null, next: pages[index + 1] ?? null };
}
