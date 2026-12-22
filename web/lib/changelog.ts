// What changed in Envi, newest first. Shown at envisecrets.com/changelog.
// Add an entry at the top for every change people would notice.

export type ChangelogEntry = {
  date: string; // YYYY-MM-DD
  version?: string; // the CLI release, when there is one
  title: string;
  summary: string;
  changes: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-12-22",
    title: "Dashboard navigation stops repeating itself",
    summary: "Each destination now lives in one place: the icon rail switches product areas, the sidebar holds your projects and administration.",
    changes: [
      "The sidebar no longer repeats Overview, Secrets, Access, Audit log, Insights, Agents and Integrations next to the icon rail, and New project appears once instead of twice.",
      "Agents gets its own bot icon, distinct from Users, and the operator Instance link sits under Administration without its own heading. On mobile the drawer still lists every destination, grouped as Workspace, Project and Administration.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Vercel projects get an overview",
    summary: "Linked Vercel projects now open as an overview instead of hiding behind a dropdown.",
    changes: [
      "Each linked project is a card with its environments, sync status, secret count and last sync. Open a project to see its Development, Preview and Production details, and use View projects to come back.",
      "Projects in the sidebar now expands to list every project, so switching is one click from anywhere. Clicking your profile at the bottom left opens Settings and Sign out.",
      "Agents in the sidebar opens the whole workspace fleet. Projects are no longer split into Cloud and Local types: create a normal project, then add an encryption key for local .env files whenever you want one. Key creation and fetches appear in the audit log, and existing local projects keep their key and gain the normal secrets view.",
      "The sidebar no longer repeats a project dropdown under a Project heading, since Projects already expands to every project. The current page is a neutral raised row instead of an orange-bordered pill.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Agent guide and support knowledge base",
    summary: "Agents now get a dashboard navigation map with their MCP instructions, and the full guide and knowledge base live in the repo.",
    changes: [
      "MCP instructions now tell agents exactly where to send you in the dashboard for values, approval cards, policies and billing.",
      "docs/AGENT-GUIDE.md covers every MCP tool and flow; docs/KNOWLEDGE-BASE.md is a plain-markdown support knowledge base.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Support chat on the homepage and docs",
    summary: "A customer-service chat widget now loads on public pages, so help is one tap away.",
    changes: [
      "The widget loads in browser idle time, so the homepage stays fast on low-end devices. It never runs in the dashboard or on sign-in pages.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Homepage runs smoother on low-end devices",
    summary: "The hero animation now adapts to the device instead of assuming a fast one, with the same picture everywhere.",
    changes: [
      "Capable devices keep the moving strands at a capped frame rate and resolution. Low-end hardware, data saver and reduced motion keep the identical static strands, and a device that cannot hold the frame budget switches to them automatically.",
      "The strands pause while you scroll, the sticky header drops its backdrop blur on touch screens, and below-fold sections render as you approach them.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Agents page: approvals first, then the fleet",
    summary: "Pending task, proxy and minted-credential approvals now sit at the top of Agents, above agent cards or a table, with detail in a drawer.",
    changes: [
      "Needs you cards gather approvals from every environment in the workspace, so deciding no longer means hunting through Secrets. The strip disappears when nothing is waiting.",
      "Agent cards show state, 7-day activity, scope and waiting count, with search and All, Active, Suspended and Waiting filters. A table view covers larger fleets.",
      "Opening an agent slides in a drawer with activity, project access, MCP setup, proxy, minted and egress receipts, and the danger zone.",
    ],
  },
  {
    date: "2026-12-22",
    title: "3 free agents on Envi Cloud, unlimited on Team",
    summary: "The free plan now includes 3 agents per workspace, matching the pricing page. Team, pay as you go with a saved card, and self-hosted instances have no agent limit.",
    changes: [
      "The Agents page shows free-plan usage (for example, 2 of 3 free agents). At the limit, New agent offers an upgrade to Team instead of the create form.",
      "Revoking or deleting an agent frees its slot. Workspaces already over 3 agents keep using them; only creating another waits for an upgrade or a freed slot.",
    ],
  },
  {
    date: "2026-12-22",
    title: "The homepage now says what Envi is for: agents",
    summary: "Secrets manager for your agents and your team. Secrets your agent can use, never see in chat. The landing page leads with agent identity, approvals and receipts.",
    changes: [
      "New hero and product walkthrough: each agent gets an identity, tasks are approved on a card, and every use leaves a receipt.",
      "The protection section now covers the secret proxy, minted credentials and the egress allowlist. Pricing states 3 free agents on Individual and unlimited agents on Team.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Minted credentials: short-lived GitHub and AWS access for agents",
    summary: "Instead of handing an agent a long-lived key, Envi mints a scoped credential that expires within an hour.",
    changes: [
      "A manager adds a mint policy in Secrets for a GitHub App or an AWS role, with an exact scope: repositories and read/write permissions, or non-wildcard actions and resource ARNs. Provider config is sealed to the server key by explicit opt-in.",
      "Scope outside policy, or production without explicit allowance, shows an approval card in Secrets (allow once, always allow, deny). Every mint leaves a receipt naming agent, provider, scope and outcome, never a value.",
      "Active mints are listed with expiry and can be revoked. GitHub tokens are deleted immediately; AWS sessions cannot be invalidated early, so their short expiry is the control. New envi_mint MCP tool and envi mint CLI command.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Egress allowlist for approved agent tasks",
    summary: "An approved task declares the destinations it may reach. A new destination asks again, and other destinations are blocked for clients honouring proxy settings.",
    changes: [
      "Declare destinations per task with ENVI_AGENT_TASK_EGRESS as exact host:port pairs. They appear on the approval card and in the approved-task list in Secrets.",
      "The CLI runs a local filtering proxy for the task and receipts allowed and blocked calls. Raw sockets and clients ignoring proxy settings can bypass it: this is layered enforcement, not a firewall.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Secret proxy: agents use API keys they never see",
    summary: "An agent calls an API through Envi, Envi attaches the secret server-side, and only the response comes back.",
    changes: [
      "Opt one secret in for one agent with a policy: allowed host, methods and path prefix, header template, rate limit, and an explicit production allowance. Everything else is denied by default.",
      "A request outside policy shows an approval card in Secrets (allow once, always allow, deny), and every call leaves a receipt naming the agent, secret, destination and outcome, never a value.",
      "New envi_proxy MCP tool and envi proxy CLI command. Private, loopback and metadata addresses are refused and redirects are not followed.",
    ],
  },
  {
    date: "2026-12-22",
    title: "Task approvals bind to the code, not the command name",
    summary: "An approved agent task now carries a fingerprint of what it runs. Change the code and Envi asks again before secrets move.",
    changes: [
      "Starting an agent task fingerprints the command and working tree. A new task, changed code, a new secret, or any production run shows an approval card in Secrets: allow once, always allow this exact code, or deny.",
      "Approved tasks are listed in Secrets with their secret names and can be revoked in one tap. A denial is remembered for that exact code, so a refused task does not keep asking.",
      "Project managers get an email when a task needs a decision, naming the agent, command and secret names, never a value.",
    ],
  },
  {
    date: "2026-12-21",
    title: "Docs, redesigned",
    summary: "The documentation home now opens with a hero, start-here cards and section tabs, with search in the top bar.",
    changes: [
      "New docs home: hero with a terminal preview, Start here and Run your secrets card grids, and a why-teams table.",
      "Section tabs (Get Started, Concepts, Guides, Self-Hosting) under the top bar, and a search pill that jumps to the sidebar filter.",
      "Cards, tables and code blocks got the same rounded, bordered treatment across every page.",
    ],
  },
  {
    date: "2026-12-21",
    version: "v1.12.0",
    title: "Envi Agents and Vercel sync",
    summary: "Let an agent request the keys your app needs, fill them in Envi and sync the environment to Vercel.",
    changes: [
      "Connect agents through MCP, review requests by environment and preview approved tasks.",
      "Set access deadlines for agents and collaborators or suspend access manually.",
      "Import selected Vercel projects and variables. Enable sync and optional redeploys per target.",
      "Push once with `envi vercel push` using your existing Vercel CLI session.",
      "Switch projects in the sidebar and review pending requests from Overview.",
      "Refresh the pre-commit check with `envi hooks install` to inspect staged env files.",
    ],
  },
  {
    date: "2026-12-21",
    title: "Vercel setup guide",
    summary: "Open the guide from Integrations to connect a team, sync a Preview environment or push once from the CLI.",
    changes: [],
  },
  {
    date: "2026-12-21",
    title: "Manage agents without leaving the roster",
    summary: "Create and edit agents in centered dialogs while keeping your place on the Agents page.",
    changes: ["Search projects when creating an agent.", "Review permissions and copy one-time keys in focused dialogs."],
  },
  {
    date: "2026-12-21",
    title: "Review Vercel changes by environment",
    summary: "Choose a linked project, review missing variables and control sync for Development, Preview and Production separately.",
    changes: [
      "Paste a Vercel team URL or enter the slug. Add newly shared projects without reconnecting.",
      "Select missing variables by name and import them without exposing values in the browser.",
      "Check recent sync results and review changes made in Vercel before resuming sync.",
      "Retry a failed redeploy without repeating successful variable updates.",
    ],
  },
  {
    date: "2026-12-21",
    title: "Review agent requests from your dashboard",
    summary: "See pending requests on Overview, compare agent permissions in Access and review activity by agent.",
    changes: ["Retry a temporary account error without repeating sign-in.", "Open forms in compact centered dialogs, with a full-height editor for secret entry and import.", "Enter email and authenticator codes in a focused six-digit dialog.", "Connect Vercel projects and configure sync per environment.", "Set access deadlines and pause collaborators or agents.", "Switch dashboard views faster and load workspace counts in one request.", "Simplified the Vercel card to a single Connect action.", "Scan agent names and last use in a borderless roster with clearer typography.", "Open an environment directly from Overview or switch environments in one click.", "Switch projects from the sidebar.", "Retry failed project loads without seeing an empty workspace.", "Review the target environment and secret before approving a request."],
  },
  {
    date: "2026-12-21",
    title: "Time-limited access for collaborators and agents",
    summary: "Give people and agents an optional access deadline, or pause and restore their access manually.",
    changes: ["Choose 30 minutes, 40 minutes, 1 hour, or a custom duration. Collaborator invitation timers start on acceptance."],
  },
  {
    date: "2026-12-21",
    title: "Push secrets from the CLI to Vercel",
    summary: "Use envi vercel push with your existing Vercel CLI login and linked project.",
    changes: ["Choose the Vercel environment explicitly and preview which variable names would be sent."],
  },
  {
    date: "2026-12-20",
    title: "Vercel project and environment sync",
    summary: "Connect selected Vercel projects, import them into Envi, and enable sync for each environment.",
    changes: ["Vercel can redeploy a linked target after its managed variables change."],
  },
  {
    date: "2026-12-20",
    title: "Envi support page",
    summary: "Find documentation, report problems and get directions for private support.",
    changes: [],
  },
  {
    date: "2026-12-20",
    title: "Envi integration policies",
    summary: "Added an End User License Agreement and Privacy Policy for the Vercel integration.",
    changes: [],
  },
  {
    date: "2026-12-20",
    title: "Integration availability",
    summary: "The catalog adds Pxxl, uses platform logos, and marks each integration Coming soon.",
    changes: [],
  },
  {
    date: "2026-12-20",
    title: "Integrations grouped by purpose",
    summary: "Find Vercel first under Deployment platforms, and GitHub Actions and Docker under Workflows.",
    changes: [],
  },
  {
    date: "2026-12-20",
    title: "Discover agent requests and preview tasks",
    summary: "Envi MCP lists previously declared keys and explains which approvals and tasks are available.",
    changes: ["Preview tasks without starting a command. See setup and rotation information for requested keys."],
  },
  {
    date: "2026-12-20",
    title: "Envi MCP loads instructions on connection",
    summary: "Agents receive current setup guidance whenever the MCP server starts.",
    changes: ["The identity check reports when the installed tools need updating."],
  },
  {
    date: "2026-12-20",
    title: "Underlined project tabs",
    summary: "An orange underline follows the active project tab.",
    changes: ["The tab label stays visible as the underline moves."],
  },
  {
    date: "2026-12-20",
    title: "Bulk actions for agent requests",
    summary: "Save all entered values together or select individual requests in Secrets.",
    changes: ["Dismiss selected requests in one confirmation while keeping saved secrets."],
  },
  {
    date: "2026-12-20",
    title: "Theme and agent task preferences",
    summary: "Choose System, Light or Dark in Settings. Quick theme switches remain on the homepage and docs.",
    changes: ["Newly filled requests allow the current agent session to use the secret when project tasks are enabled. Turn this off in Settings under Agents."],
  },
  {
    date: "2026-12-20",
    title: "Setup guides for requested secrets",
    summary: "Expand an agent’s guide in Secrets to see what a variable does and where to get its value.",
    changes: ["Read setup instructions alongside the value field without leaving Secrets."],
  },
  {
    date: "2026-12-20",
    title: "Optional agent requests",
    summary: "Agents can mark environment variables as optional in Secrets.",
    changes: ["Optional values stay visible without blocking readiness or approved tasks."],
  },
  {
    date: "2026-12-20",
    title: "A clearer workspace",
    summary: "Find project permissions and missing secrets directly below the selected agent.",
    changes: ["Create agents from the page header and expand MCP setup to inspect the prompt.", "Updated navigation, forms and tables across light and dark themes."],
  },
  {
    date: "2026-12-20",
    title: "Connect projects from the Agents dashboard",
    summary: "Open Connect project to choose a project and its permissions in one dialog.",
    changes: ["Create a cloud project from the same dialog when you need one."],
  },
  {
    date: "2026-12-20",
    title: "Local development with envii",
    summary: "Run make dev to preview dashboard and API changes with a local database and a separate CLI session.",
    changes: ["Run make dev-cli to rebuild envii after changing the CLI."],
  },
  {
    date: "2026-12-20",
    title: "Smoother page transitions",
    summary: "Envi applies your theme before the first paint and animates the logo while pages load.",
    changes: ["Featured integrations now show the Cloudflare Workers, GitHub Actions and Docker logos.", "Dashboard, settings, admin, Vault, portal and docs notifications now float above the page and dismiss automatically.", "The active highlight glides between sidebar links and project tabs. Dashboard panels show the Envi mark while their data loads. The logo stays still when reduced motion is enabled."],
  },
  {
    date: "2026-12-20",
    title: "Faster secret lists",
    summary: "Rotation schedules load together, and refreshing Secrets keeps unfinished agent requests in place.",
    changes: ["Choose a preset, Never, or a custom lifetime when creating an agent key.", "Refresh buttons now use a compact icon across web and desktop.", "Press / to filter secret names and Escape to clear the filter.", "Agent actions now confirm when a change is saved."],
  },
  {
    date: "2026-12-20",
    title: "Project connections for agents",
    summary: "Have an agent create environments and request missing keys directly in Secrets.",
    changes: ["Fill placeholders without copying a dotenv file. Approve individual values for a session’s development or deployment tasks."],
  },
  {
    date: "2026-12-20",
    title: "Envi Agents",
    summary: "Connect coding agents over MCP with a separate identity and named secret grants.",
    changes: ["Create roles, approve operations, rotate keys and review activity under Dashboard → Agents.", "Run envi mcp with an agent key. Check GitHub workflow status without returning the token."],
  },
  {
    date: "2026-12-20",
    title: "A refreshed Mac interface",
    summary: "The Mac app now shares the dashboard’s icons and typography.",
    changes: [
      "An ember dot marks the selection in the sidebar, command menu and menu-bar panel.",
      "The overview rearranges its four figures into two rows in narrower windows.",
    ],
  },
  {
    date: "2026-12-20",
    title: "Git checks the staged .env file",
    summary: "The Envi hook checks what Git will commit and keeps unstaged edits out of the commit.",
    changes: [
      "Run envi hooks install again to update the hook. Existing hook managers can call envi hooks check.",
      "Both encrypt and decrypt require --force to replace a separate output file.",
    ],
  },
  {
    date: "2026-12-20",
    title: "New navigation for the homepage and docs",
    summary: "The homepage and documentation now share the dashboard’s typography, controls and icons.",
    changes: [
      "Open the mobile navigation from the left on the homepage and in the docs.",
      "Find the same topic icons in the docs sidebar and guide cards.",
      "Scroll long commands without losing sight of the copy button.",
    ],
  },
  {
    date: "2026-12-20",
    title: "A new sidebar for the dashboard and Vault",
    summary: "On phones and tablets, open the left sidebar to switch pages, visit settings or sign out.",
    changes: [
      "Switch Vault workspaces and open Envi Cloud or Docs from the mobile sidebar.",
      "The dashboard and Vault now share typography, buttons and custom icons.",
      "Project navigation stays in the mobile sidebar so more of the page fits on screen.",
    ],
  },
  {
    date: "2026-12-20",
    title: "A new layout for Envi Vault",
    summary: "Vault brings workspace controls together and gives your records more room.",
    changes: [
      "New custom icons distinguish workspaces, item types and access controls.",
      "Sort agency clients by name and search business companies.",
      "Switch between compact tabs on phones and a sidebar on larger screens.",
    ],
  },
  {
    date: "2026-12-19",
    version: "v1.11.1",
    title: "Encrypt .env files you can safely commit",
    summary: "Local projects let Envi hold only the encryption key while your secrets stay in an encrypted file in your repo.",
    changes: [
      "Create a local project with envi project create <name> --local, or pick Local .env files in the dashboard — Envi stores the key, never the values.",
      "envi encrypt encrypts .env in place so the file itself is safe to commit; envi decrypt turns it back into plaintext on your machine.",
      "envi hooks install stops a commit that would include a plaintext .env and offers to encrypt it instead.",
      "envi run --file .env -- <command> runs your app with the values injected, without writing plaintext to disk.",
    ],
  },
  {
    date: "2026-12-19",
    title: "A calmer dashboard overview",
    summary: "The overview now leads with your workspace numbers instead of repeating the project list.",
    changes: [
      "Total projects, total secrets and last active sit in one ruled row — no filler text.",
      "Recent activity and a compact project list use the rest of the page; the full searchable library lives on Projects.",
    ],
  },
  {
    date: "2026-12-19",
    title: "Payments now run on Paystack",
    summary: "Billing checkout and saved-card charges moved from Bachs to Paystack.",
    changes: ["Cards saved through Bachs do not carry over; your next payment saves a card with Paystack."],
  },
  {
    date: "2026-12-19",
    title: "Review company activity in Envi Vault Business",
    summary: "Company owners can see who invited employees, changed access, revealed a sample login or offboarded a teammate.",
    changes: ["The activity feed also records verified invite acceptance, cancellations, group creation and membership changes."],
  },
  {
    date: "2026-12-19",
    title: "Try company vaults in Envi Vault Business",
    summary: "Create company vaults, organize test accounts into groups and grant access to fictional samples.",
    changes: [
      "View, Edit and Manage access are separate vault permissions.",
      "Invite employees with a verified email code and revoke their company vault access when they leave.",
    ],
  },
  {
    date: "2026-12-19",
    title: "Explore My Vault in Envi Vault Personal",
    summary: "Add fictional logins and notes to a private Personal vault.",
    changes: [
      "Search your samples, open a note, or reveal and copy a fictional login.",
      "Invite Viewers and Editors to a Personal shared vault. Shared samples are separate copies.",
    ],
  },
  {
    date: "2026-12-19",
    title: "Save clients and websites in Envi Vault",
    summary: "Use your Envi account to save agency client contacts, domains and website details.",
    changes: [
      "The Clients page remembers your records when you return.",
      "Edit a website draft, preview its handoff, and publish a separate snapshot.",
      "Invite a client by email and copy a reusable handoff link. The client verifies their email before opening the handoff.",
      "Share sample logins with specific contacts. Each reveal or copy requires a fresh email code.",
      "Review handoff publication, invitations, login sharing and verified access in Agency Activity.",
    ],
  },
  {
    date: "2026-12-19",
    title: "Preview a website handoff in Envi Vault",
    summary: "Open a sample client portal to find website details, agency support and a shared login.",
    changes: ["The preview uses fictional records and a simulated email check."],
  },
  {
    date: "2026-12-18",
    title: "A new project library and simpler navigation",
    summary: "Find projects by name or description, then switch between cards and a compact list.",
    changes: [
      "Open Quick search from the dashboard header or press Cmd or Ctrl + K.",
      "On phones, open the navigation menu to see every workspace section.",
      "Scroll through the homepage to see how environments, permissions and the audit log work together. All sample values stay masked.",
      "Start your first month of Team without a card on a new USD workspace. Pay $4 per month after that.",
      "Open billing from the homepage banner or visit GitHub beside the theme toggle.",
      "Compare Envi Cloud Individual, PayGo and Team pricing alongside free self-hosting.",
      "The Vault preview has clearer category tabs in both light and dark mode.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Free Team month with your card",
    summary: "Adding your card on the billing page starts one free month of Team; after that the saved card is charged monthly. The card number never touches Envi.",
    changes: [
      "The billing page is just your card and the trial terms: add the card, get Team free for a month, then pay monthly on that card.",
      "Your card number goes to the payment provider only; Envi keeps just the brand and last four.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Email-first sign-in",
    summary: "Signing in starts with just your email. New addresses choose a password and set up two-step sign-in before their first session; existing ones take an emailed code, then the authenticator only when it's on.",
    changes: [
      "Type your email first: a new address goes password, emailed code, then mandatory authenticator enrollment; an existing one goes emailed code, then the authenticator only if the account has it.",
      "No password step for existing users: the emailed code signs in on its own, and accounts without two-step sign-in stop at the code.",
      "Two-step sign-in is mandatory for every new account, enrolled before the first session exists.",
      "The sign-in page says whether an address is new so it can route you; that answer reveals account existence and carries nothing else.",
    ],
  },
  {
    date: "2026-12-14",
    title: "A project-first dashboard",
    summary: "Overview lists every project with search and inline creation, each project gets tabs for secrets, access, audit log, insights, and integrations, and every secret row carries its own rotation switch.",
    changes: [
      "Overview is a searchable project library: cards show the description and environment count, and New project grows inline without leaving the list.",
      "Inside a project, tabs run Secrets, Access, Audit log, Insights, and Integrations under the context bar.",
      "The secrets toolbar sorts A to Z, uploads .env files, and holds one Add New menu; each row has a rotation switch plus a rotate-now button wired to the rotation API.",
      "Access shows each collaborator's role and project scope, and one invite sends to several comma-separated addresses.",
      "Insights and the audit log are free on every plan; integrations list Cloudflare Workers as coming soon.",
      "Sign-in provider buttons are full-width labeled rows instead of bare icons.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Secrets rotate themselves",
    summary: "Turn on rotation for a secret and Envi replaces its value with a fresh random one on schedule, or rotate it now with one command.",
    changes: [
      "`envi rotate KEY` replaces a value at once; `envi rotate KEY --enable --interval 30` turns on rotation every 30 days (`--disable` turns it off).",
      "Due secrets rotate hourly from the API, audited as secret.rotate with no person attached.",
      "Each secret carries its own schedule: off and every 30 days unless set.",
    ],
  },
  {
    date: "2026-12-14",
    title: "The CLI now decrypts on your device, not our server",
    summary: "Reads and writes from the CLI open and seal secrets locally with your own key. The server files the sealed boxes without opening them, and your device seals the key for teammates who lack it.",
    changes: [
      "Pull, push, and run decrypt values on your machine; the sealed boxes are unreadable on the server.",
      "Opening an environment shares its key with teammates automatically, sealed for each of them.",
      "Local writes are audited like before, marked as local.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Edit secrets inline, like Infisical",
    summary: "Secret rows edit in place with Save and Undo, a quick-add row takes new secrets without a dialog, and the sidebar reads Secrets, Access, Audit log.",
    changes: [
      "Clicking Edit turns the value into a field in the row: Save or Cmd/Ctrl+Enter writes a new version, Undo or Escape drops the draft.",
      "A pinned row under the table adds secrets inline; pasting several KEY=value lines opens the import panel prefilled.",
      "Sidebar renamed Sharing to Access and Activity to Audit log; the command palette shows shortcut hints.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Richer project cards, creation from Overview",
    summary: "Project cards show each project's description and environment count, and a New project button on Overview means you never visit the Projects page just to create one.",
    changes: [
      "Project cards show the description and how many environments the project holds.",
      "New projects take an optional description, shown on the card.",
      "Overview has a New project button next to the greeting.",
    ],
  },
  {
    date: "2026-12-14",
    title: "No more monospace",
    summary: "The dashboard, site, and docs now use Inter everywhere: keys, values, commands, and code are set in the same typeface as the rest of the interface.",
    changes: [
      "Secret keys, values, commands, IDs, and code blocks now render in Inter instead of JetBrains Mono.",
      "Section labels, kickers, and docs group labels are Inter caps.",
    ],
  },
  {
    date: "2026-12-14",
    title: "Projects open into their secrets",
    summary: "The dashboard is project-first now: pick a project and you land on its secrets, with sharing and activity scoped to the same project. No more choosing a project on one page to see its secrets on another.",
    changes: [
      "Clicking a project opens it straight onto its Secrets page; the sidebar runs Overview, Secrets, Sharing, Activity, then Projects.",
      "The top bar shows the project you're in with a Switch link back to the list, instead of a project picker on every page.",
      "Switching projects from the Cmd+K palette enters the new project the same way.",
    ],
  },
  {
    date: "2026-12-12",
    title: "A faster dashboard: palette, loader, smarter secrets",
    summary: "Getting around and adding secrets takes fewer steps: a Cmd+K command palette, an Envi-mark loading animation, one-key sidebar toggle, and an Add secrets panel with environment chips, paste-to-queue and Generate.",
    changes: [
      "New command palette on Cmd+K (Ctrl+K): go to pages, switch project or environment, add a secret, or copy a key name, all filtered as you type.",
      "The loading spinner is now the Envi mark: the bar draws once, then the ember dots keep time. Reduced-motion settings show it still.",
      "Press B to collapse the sidebar to its icon rail and back, anywhere outside a text field.",
      "Add secrets writes to every environment whose chip is on, queues pasted KEY=value lines at once, fills unguessable values with Generate, and imports .env files without leaving the panel.",
    ],
  },
  {
    date: "2026-12-12",
    title: "Sign in with GitHub",
    summary: "The sign-in page has a working \"Continue with GitHub\" button. It signs you in through your GitHub account, creating your Envi account on your verified email the first time.",
    changes: [
      "New \"Continue with GitHub\" button on the sign-in page, shown where the placeholder was. Google stays a placeholder.",
      "GitHub sign-in follows the email rules: new verified emails get an account; accounts with a password keep signing in with it.",
      "Self-hosted instances can turn it on with GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET; users-file instances keep their admin-owned list.",
    ],
  },
  {
    date: "2026-12-11",
    title: "A simpler first sign-in",
    summary: "The sign-in form asks for your email and password together. Your password email now shows a temporary password once; you sign in with it, then choose your own and turn on two-step sign-in.",
    changes: [
      "The switch-over is on December 16, 2026: we delete the old server key and its escrow copies. Choose your own password and turn on two-step sign-in before then. After that date we can no longer restore access to an account still on its temporary password.",
      "First sign-in is one guided screen: choose your password, set up your authenticator app, save your recovery key, done. Steps you've already done are skipped.",
      "One recovery key instead of two kinds of code: it resets a forgotten password and gets you past a lost phone. The ten two-step recovery codes are gone.",
      "Settings is reorganised into cards, with changes opening in a side panel.",
      "Email and password are on one form, followed by the emailed code and, when it's on, the authenticator code.",
      "The link in \"Your Envi password\" shows a temporary password once, then stops working. Lost it? Choose \"email me one\" on the sign-in page.",
      "Before the dashboard, Envi asks you to replace a temporary password with your own and to turn on two-step sign-in.",
    ],
  },
  {
    date: "2026-12-10",
    title: "Passwords, two-step sign-in and a key for every environment",
    summary: "Your secrets are now protected by keys that only your password unlocks, instead of one server key for everyone. Read why in the blog post: envisecrets.com/blog/one-key-was-too-few.",
    changes: [
      "Sign in with your password, then a code we email you, then (once you turn it on) a code from any authenticator app. Your password never leaves your device: the browser, the CLI and the Mac app run Argon2id over it.",
      "Each environment and each project's key-value store has its own data key, sealed to each person with access and wrapped for each service token.",
      "You get a recovery key when you set your password, and ten recovery codes when you turn on two-step sign-in. Forgot your password? Reset it from the sign-in page.",
      "Settings has your password, two-step sign-in, \"remember devices for 30 days\" (off by default) and a new recovery key.",
      "Everyone gets a set-password email once, and is signed out once. Update the CLI with `envi update now`; it asks for your password and the authenticator code when needed, and can remember the computer.",
      "Service tokens keep working: each picks up its key the first time it's used. Run each one at least once before the switch-over, or make a new one.",
    ],
  },
  {
    date: "2026-12-09",
    title: "Fewer surprise sign-outs",
    summary: "When two requests refreshed your session at the same moment, one of them lost and signed you out. Now both get through.",
    changes: [
      "The server accepts a refresh token used twice within 30 seconds, as long as the session the first use made is still signed in.",
      "The CLI picks up a session the Mac app or another envi command just refreshed, instead of saying your session expired.",
    ],
  },
  {
    date: "2026-12-08",
    title: "Ask for access from a cloned repo",
    summary: "Clone a repo with a committed envi.toml, run `envi`, and it offers to ask the project's owners for access. They get an email and approve it in a click.",
    changes: [
      "Requests show on the Sharing page of the dashboard and the Mac app, for every project you manage. Pick read, write or manage, then Approve, or Decline.",
      "The person who asked gets an email when they're approved.",
      "Asking again while a request is open sends nothing new; after a decline, there's a day before they can ask again.",
      "A command refused for lack of access now says to run `envi` in the project's folder to ask.",
    ],
  },
  {
    date: "2026-12-08",
    title: "Just type envi",
    summary: "Run `envi` on its own: it signs you in if needed, then shows the project, the environment and what to do next. No command needs `envi auth` first any more.",
    changes: [
      "`envi switch <name>` changes environment; `envi env` lists them, `envi env create <name>` and `envi env delete <name>` add and remove them. Commands take `--env <name>`. The old `origin` words still work.",
      "`envi mod` opens the secrets in your own editor (`$EDITOR`, nano or vi). Save and close to push; a mistake reopens the editor with the problem at the top.",
      "`envi run`, `envi pull` and plain `envi` warn about keys another environment has and this one doesn't.",
      "A self-hosted instance prints its own install line, which installs envi pointed at that server. Installing from envisecrets.com points it back at Envi Cloud, and `envi auth` no longer asks which server.",
      "Every error now ends with the command that fixes it.",
    ],
  },
  {
    date: "2026-12-07",
    title: "Install Envi for Mac from the terminal",
    summary: "`curl -fsSL https://install.envisecrets.com/desktop.sh | sh` installs the Mac app and opens it, without macOS asking you to allow it first.",
    changes: [
      "The download page shows this command instead of a download button.",
      "`envi desktop` prints the command when the app isn't installed.",
    ],
  },
  {
    date: "2026-12-06",
    title: "Envi for Mac, and envi desktop",
    summary: "A Mac app with a menu bar panel and a window, downloadable from envisecrets.com/download. It keeps itself up to date.",
    changes: [
      "Press `⌥⌘E` in any app to find a secret and copy it; the clipboard clears after 30 seconds.",
      "The window does everything the dashboard does, plus Compare (secrets missing or different across environments) and a `⌘K` command menu.",
      "Pages show what they loaded last at once and refresh in the background; a teammate's change appears within seconds. Offline, a crossed-out cloud shows and the last data stays on screen.",
      "The app checks for updates on its own and offers a restart when one is downloaded, or use Envi > Check for Updates.",
      "`envi desktop` opens the app, or tells you where to download it.",
      "Deleting a secret now moves the environment's revision forward, so other clients see the change.",
    ],
  },
  {
    date: "2026-12-06",
    title: "A new logo",
    summary: "Envi's mark is now KEY = •••: the equals sign of a .env line, with the value side hidden behind the three dots Envi shows for a secret.",
    changes: [
      "The bar is black on light backgrounds and white on dark ones; the three dots are the only colour, in an ember gradient.",
      "New favicon, app icons and wordmark across the website, the dashboard and the docs.",
      "The website, dashboard and docs now use the logo's colours: black and white, with the ember orange as the one accent. Dark mode is true black.",
      "A new homepage look: a framed grid, square buttons, one ember-highlighted word per heading, product shots on ember panels, and a new section on where secrets end up without Envi.",
      "Sign-in is simpler: your email first, then GitHub and Google (coming soon) as icons; the CLI install command moved beside the form.",
      "Dashboard dialogs now slide in from the right and slide back out when closed.",
    ],
  },
  {
    date: "2026-12-03",
    title: "Add several secrets at once",
    summary: "The dashboard's Add secret dialog now takes as many secrets as you like and saves them together.",
    changes: [
      "Type a key and value, press Add (or Enter), and the pair joins a list; save the whole list with one click.",
      "Click a queued key to edit it, or remove it before saving. Keys that already exist are marked, since saving replaces them.",
      "A pair left in the fields is saved too, and closing the dialog asks before discarding anything unsaved.",
    ],
  },
  {
    date: "2026-12-02",
    title: "Security hardening",
    summary: "Fixes from a security review of the API, the web app and the installers. Nothing changes for normal use.",
    changes: [
      "Project names in invitation emails are escaped, so a name can't inject HTML into someone's inbox.",
      "Starting a CLI sign-in, approving one, refreshing a session and exchanging an API key are now rate limited.",
      "A single secrets write takes at most 1000 keys and 64 KiB per value, and is written in one transaction.",
      "Service tokens work only on the secrets routes, and a write API key can't manage access, credentials or billing, including on any route added later.",
      "A write service token can now delete secrets, not just set them.",
      "Every API error has the same `{code, error}` shape, and too many attempts at a login code answers 429.",
      "The self-hosted installer escapes the admin email it writes to the users file, and only fetches the instance installer over HTTPS.",
    ],
  },
  {
    date: "2026-12-02",
    title: "A new logo",
    summary: "Envi has a new mark: a yellow folded e beside the envi wordmark.",
    changes: [
      "The site, docs, Envi Cloud dashboard, favicons and app icons use the new logo in light and dark mode.",
    ],
  },
  {
    date: "2026-12-01",
    title: "Sign-in page holds only GitHub for now",
    summary: "The Google placeholder is gone; the sign-in page holds a single disabled GitHub button until OAuth is wired up.",
    changes: [
      "Removed the Google sign-in placeholder. GitHub stays as a disabled Soon button above the email code form.",
    ],
  },
  {
    date: "2026-12-01",
    title: "Welcome screen for new sign-ups",
    summary: "New accounts land on a setup page: install the CLI, sign it in, and optionally add a payment method for a free first month of Team.",
    changes: [
      "After sign-up you see install and `envi auth` commands with copy buttons. Skip finishes setup and takes you to the dashboard.",
      "Adding a payment method starts the Team plan with the first month free. The welcome screen never shows again, on any device.",
    ],
  },
  {
    date: "2026-11-30",
    version: "v1.8.0",
    title: "envi get, envi set and envi delete",
    summary: "Read, change or remove one secret from the terminal, without pulling a `.env` or opening the dashboard.",
    changes: [
      "`envi get KEY` prints just the value, so `$(envi get DATABASE_URL)` works in scripts. It works in CI with only a service token, like `envi run`.",
      "`envi set KEY=value` adds or updates secrets and leaves the rest alone. `envi set KEY` on its own asks for the value without showing it, or reads it from a pipe, so it never lands in your shell history.",
      "`envi delete KEY` removes secrets after asking; `--yes` skips the question.",
      "All three take `--origin`, and writing to a production origin asks first.",
    ],
  },
  {
    date: "2026-11-26",
    title: "Installer warns when an old envi shadows the new one",
    summary: "The install script now tells you if another `envi` earlier on your PATH will keep running instead of the copy it just installed.",
    changes: [
      "`curl -fsSL https://install.envisecrets.com | sh` (and `install.ps1` on Windows) warns with the shadowing copy's path instead of reporting success while `envi` still runs an old, possibly broken, npm or bun install.",
    ],
  },
  {
    date: "2026-11-26",
    version: "v1.7.0",
    title: "Send secrets to Cloudflare Workers",
    summary: "`envi workers` puts an origin's secrets on a Cloudflare Worker through your own wrangler, and runs `wrangler dev` with them, so there is no `.dev.vars` to keep in sync.",
    changes: [
      "`envi workers push` sets the origin's secrets on the Worker. Values go to wrangler on standard input, never in a file or an argument.",
      "`envi workers dev` runs `wrangler dev` with the secrets in its environment and nothing written to disk.",
      "`envi workers deploy` pushes, then runs `wrangler deploy`.",
      "`envi workers status` compares the names in Envi with the Worker's, and `envi workers delete <key>` removes one.",
      "A `[workers]` table in `envi.toml` maps each origin to a wrangler environment. Production asks before sending; `--yes` skips the question in CI.",
      "Names already in `[vars]` are skipped with a warning, `--prune` deletes secrets that aren't in Envi, and `--dry-run` shows the changes without sending anything.",
    ],
  },
  {
    date: "2026-11-19",
    version: "v1.6.0",
    title: "Self-hosted first, with Envi Cloud next to it",
    summary: "Envi is now made to run on your own server first. The hosted dashboard is Envi Cloud, at cloud.envisecrets.com, and it keeps its free tier and paid plans.",
    changes: [
      "envisecrets.com now shows how to install your own instance and the CLI.",
      "The dashboard moved to cloud.envisecrets.com. Old links, including invitations, take you there. Sign in once more, since sign-ins belong to the old address.",
      "Nothing changes for the CLI or CI: the API stays at api.envisecrets.com.",
      "`envi auth` asks whether you sign in to Envi Cloud or your own instance, and remembers the answer. `envi auth --cloud` or `envi auth --url <api-url>` skip the question.",
    ],
  },
  {
    date: "2026-11-19",
    title: "The shell hook is gone",
    summary: "Loading secrets when you cd into a folder is removed. `envi run -- <command>` does the same job for one command, with nothing left in your shell afterwards.",
    changes: [
      "`envi hook`, `envi allow`, `envi deny` and `envi reload` are removed.",
      "If you installed the hook, update the CLI with `envi update now`. The next shell you open takes the hook out of its startup file, with one line saying so.",
      "The install script no longer asks about the hook.",
    ],
  },
  {
    date: "2026-11-14",
    version: "v1.5.0",
    title: "Self-host Envi on your own server",
    summary: "Envi now runs on a server you own, with everything free: no billing, no email provider, no limit on people or projects. One command installs it.",
    changes: [
      "Install an instance with `curl -fsSL https://install.envisecrets.com | sh -s instance`. The same link still installs the CLI.",
      "Choose how people reach it: a domain with HTTPS from Let's Encrypt, a domain behind the reverse proxy you already run, or the server's IP on a private network.",
      "Docker keeps the instance to itself on two private networks. Postgres and Redis open no ports on the server. pm2 is there for servers without Docker.",
      "People sign in with an email and password. The admin adds people on the new Users page, gets a password to hand them, and picks which projects each one sees.",
      "A forgotten password is reset by writing a new one into the users file. Nothing is emailed.",
      "`envi set-url <api-url>` points the CLI at your instance; `envi set-url --reset` points it back at Envi Cloud.",
      "`envi-instance` looks after the server: status, logs, restart, backups and updates.",
    ],
  },
  {
    date: "2026-11-12",
    title: "A faster API, closer to you",
    summary: "The API moved to Cloudflare Workers, with the database on Neon and a Redis cache on Upstash. Nothing changes for you: the same address, the same CLI, the same data.",
    changes: [
      "api.envisecrets.com now answers from Cloudflare's network instead of a single server.",
      "The docs now live at docs.envisecrets.com, served by the same site as the dashboard.",
      "install.envisecrets.com is served by Cloudflare too.",
      "The npm package is no longer maintained. Install and update the CLI with the install script, which also works in Docker images and CI.",
    ],
  },
  {
    date: "2026-10-13",
    version: "v1.3.0",
    title: "Copy secrets to the clipboard",
    summary: "`envi copy` puts secrets on your clipboard without writing a file.",
    changes: [
      "`envi copy` copies every secret as .env lines; `envi copy KEY` copies one value.",
      "`envi copy --single` lets you pick one from a list.",
    ],
  },
  {
    date: "2026-10-02",
    version: "v1.2.0",
    title: "Delete a local .env safely",
    summary: "`envi clean` deletes your local .env only once Envi already holds the same secrets, so nothing is lost.",
    changes: [
      "`envi clean` checks the server first and refuses if the file and the server differ.",
      "`envi push --clean` pushes, then deletes the file.",
    ],
  },
];
