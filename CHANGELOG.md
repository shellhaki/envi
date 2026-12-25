# Changelog

What changed in Envi, newest first. The same list is published at https://envisecrets.com/changelog.

## 2026-12-25: One way for agents to use secrets

Agent roles and individual secret grants are gone. Agents ask for a secret by name and use it in a command you allow.

- Connected projects, requested secrets and allowed commands work as before.
- Agents can no longer read, write or rotate a secret value directly, or check a GitHub workflow with one. Do that yourself in the dashboard.
- Update the CLI with envi update now, then restart your agent’s connection. The old tools stop working.
- Self-hosting: ENVI_AGENT_ENDPOINTS does nothing any more, and you can delete it.

## 2026-12-24: Secrets are protected against quantum computers

The keys to your environments are now sealed with post-quantum encryption, and every value has been encrypted again.

- You don't need to do anything. Your account gets its new key the next time you use Envi.
- Update the CLI with envi update now. Older versions can still read secrets, but can't change them.
- Your next envi push may ask you to run envi pull first, once.
- The inventory of all our cryptography is in the repository, in docs/POST-QUANTUM.md.

## 2026-12-24: Answer your agents from one place

Everything an agent needs from you now waits in the bell beside your profile.

- See the exact command, what the agent says it does and which secrets it gets. Allow it once, always allow it, or deny it.
- Always allow survives a restart. The agent then only asks you to unlock the secrets again. Changed code and production still ask.
- Envi emails you and notifies your browser. Turn either off in Settings.
- Update the CLI with envi update now. Agents on an older version can’t run commands any more.
- Secret proxy and minted credentials are gone. An allowed command gets the real values, so allow only code you trust.
- The Envi Secrets Mac app is retired. Use the dashboard and the CLI. Envi Authenticator for Mac isn’t affected.

## 2026-12-24: The CLI opens your secrets again

After signing in through the browser, envi could refuse with "the stored key doesn't open this environment".

- Fixed on our side, so there is nothing to update. Your secrets were never lost or changed.
- If you run your own Envi server, update it to get the fix.

## 2026-12-24: Envi Vault is open, as a beta

Keep passwords, cards, notes, contacts and secret phrases at vault.envisecrets.com. Only you can open them.

- Use it in any modern browser, or add it to your phone or computer. It opens without a connection too.
- Your master password never leaves your device. Neither we nor your Envi account can open your Vault.
- Secret phrases for crypto wallets are locked twice, and need your master password each time.
- Bring items from Chrome, Safari, Firefox, Bitwarden, 1Password, Proton Pass, LastPass and others.
- Vault hasn't had an outside security audit yet. Keep a backup, and a paper copy of any secret phrase.
- Adding Envi Authenticator to your home screen now fits every phone, and shows the steps for iPhone.

## 2026-12-24: Envi Authenticator is here

Sign-in codes on your Mac, your phone and in any browser. Free and open source.

- Get the Mac app, or add the web app to your home screen, at envisecrets.com/authenticator. Windows and Linux are coming soon.
- Move your codes from Google Authenticator, Ente Auth, Proton Authenticator and others, with steps for each app.
- Signing in from the home page now asks which product to open.
- Signing out of one product leaves the others signed in. Envi asks before it signs you in to that product again.
- Signing out of your Envi account now also ends the Secrets dashboard session in that browser, within 15 minutes.
- The docs have a page on how Envi fits together, and a section with its own security pages for each product.
- Tables in the docs show as tables again.

## 2026-12-24: One home page for every Envi product

envisecrets.com now shows Vault, Authenticator and Secrets. Each has its own page.

- The Secrets page moved to envisecrets.com/secrets. Old links to its sections still work.
- Vault is marked as coming soon, because it is not released yet.
- The Envi logo no longer disappears from public pages after you collapse the dashboard sidebar.
- Docs for Secrets moved to docs.envisecrets.com/secrets. Old addresses take you there.

## 2026-12-23: One Envi account

Envi Cloud now signs you in at auth.envisecrets.com, with one account for every Envi product.

- Sign in with your password and an emailed code. Your password never leaves your browser.
- If you already chose a password, it still works. If you never did, use Forgot password once to set one.
- Your username and picture show in the dashboard. Change them in Settings.
- Envi Cloud no longer asks for a code from an authenticator app.
- Recovery keys, API keys and signed-in terminals work as before.
- Reset your password? Your recovery key opens your secrets again.
- envi auth --email no longer works on Envi Cloud. Run envi auth and approve it in your browser.
- Self-hosted instances keep their own sign-in.

## 2026-12-23: A simpler dashboard and homepage

Every dashboard screen shows less, with the thing you came to do first.

- Agents lists each agent in one row. Click a row to edit, suspend or revoke it.
- Approval requests look the same on Agents and in Agent tools, and list the secrets, destinations and changed files.
- Sort secrets from the Key heading. Agent filters and the open Agent tools section stay in the link you share.
- Settings has four sections. Theme and sign out are under Account.
- Integrations shows Vercel and the setup guides you can use today.
- The dashboard now follows your theme, with a full light mode.
- Settings opens inside the dashboard, with the sidebar in place.
- Overview shows your total secrets, how many are keys or passwords, and your plan. Envi tells keys from settings by name and never opens a value to count it.
- Website updates no longer leave pages unstyled for a few minutes while the new version spreads.

## 2026-12-23: Agent tools and project audit history

Secrets opens directly to the masked key list. Agent tools keeps requests and policies together for the selected environment.

- Review pending requests, expand completed requests and manage proxy or mint policies from Agent tools.
- A project's audit log shows its own latest 100 events, even when other projects are busier.
- Search people in Access and Users, and see the current plan first in Billing.
- Each docs link now shows its own title, summary and three topics in the preview image.

## 2026-12-22 · v1.16.0: Self-host on Boxd and manage secret rotation

Set up a separate Envi instance on your own Boxd machine from the Cloud dashboard.

- Choose an organization, name your instance and add administrators and contributors before deployment.
- Copy team passwords and open your dashboard after the API and dashboard pass health checks.
- MCP revision 7 adds envi_rotation for scoped generation and rotation requests.
- The self-host API now uses Bun 1.5 ahead-of-time compilation and checks scheduled rotations hourly.

## 2026-12-22: Manage rotation by environment

Open Rotation in a project to review active schedules, adjust intervals or replace a local secret.

- Choose a length when generating a secret and review the 30-day rotation option before saving.
- Rotation checks the name and value to exclude ordinary settings and recognized provider credentials.
- Agents can request generation and rotation with named grants and one-time approval.
- Agent requests use neutral surfaces and borders.

## 2026-12-22: Review agent work by project

See active sessions, review requests in one inbox and queue Vercel redeploys with approval.

- Review scoped requests, enable browser alerts and end a session or suspend the entire agent.
- Copy the setup prompt after saving the key. MCP revision 6 adds capability requests and workflow discovery for GitHub, AWS, HTTP and Vercel.
- Switch between horizontal Settings tabs. The account menu stays on screen and expiry switches keep their shape in dialogs.

## 2026-12-22: Dashboard navigation refinements

Switch projects from the header, keep the current tab and reach project sections on mobile.

- Open Integrations directly from the rail and find account actions even with the rail collapsed.
- Completed agent requests, policies and encrypted file setup now expand on demand.
- Use the keyboard to create environments from the picker.
- Mobile forms keep field text readable on focus and wrap controls on narrow screens.

## 2026-12-22: Dashboard navigation stops repeating itself

Each destination now lives in one place: the icon rail switches product areas, the sidebar holds your projects and administration.

- The sidebar no longer repeats Overview, Secrets, Access, Audit log, Insights, Agents and Integrations next to the icon rail, and New project appears once instead of twice.
- Agents gets its own bot icon, distinct from Users, and the operator Instance link sits under Administration without its own heading. On mobile the drawer still lists every destination, grouped as Workspace, Project and Administration.

## 2026-12-22: Secret proxy is now the default

Known API keys are proxied automatically. Agent code needs no changes and never sees the value.

- Saving a known-provider API key (OpenAI, Anthropic, Stripe, GitHub and similar) creates its proxy policy automatically; production still asks the first time.
- Approved agent tasks get a placeholder value plus HTTP(S)_PROXY routing through a local Envi proxy with an ephemeral CA, so normal SDK and curl calls just work.
- Unknown destinations file an approval card naming the host and secret; always-allow creates the policy. Every call leaves a receipt.
- A copy of proxied secrets is sealed to the proxy and leaves end-to-end encryption. Opt any secret out in Secrets, under Secret proxy. Database URLs and signing keys are never proxied.
- New CLI form: envi proxy run --env <id> -- <command>.

## 2026-12-22: Vercel projects get an overview

Linked Vercel projects now open as an overview instead of hiding behind a dropdown.

- Each linked project is a card with its environments, sync status, secret count and last sync. Open a project to see its Development, Preview and Production details, and use View projects to come back.
- Projects in the sidebar now expands to list every project, so switching is one click from anywhere. Clicking your profile at the bottom left opens Settings and Sign out.
- Agents in the sidebar opens the whole workspace fleet. Projects are no longer split into Cloud and Local types: create a normal project, then add an encryption key for local .env files whenever you want one. Key creation and fetches appear in the audit log, and existing local projects keep their key and gain the normal secrets view.
- The sidebar no longer repeats a project dropdown under a Project heading, since Projects already expands to every project. The current page is a neutral raised row instead of an orange-bordered pill.

## 2026-12-22: Agent guide and support knowledge base

Agents now get a dashboard navigation map with their MCP instructions, and the full guide and knowledge base live in the repo.

- MCP instructions now tell agents exactly where to send you in the dashboard for values, approval cards, policies and billing.
- docs/AGENT-GUIDE.md covers every MCP tool and flow; docs/KNOWLEDGE-BASE.md is a plain-markdown support knowledge base.

## 2026-12-22: Support chat on the homepage and docs

A customer-service chat widget now loads on public pages, so help is one tap away.

- The widget loads in browser idle time, so the homepage stays fast on low-end devices. It never runs in the dashboard or on sign-in pages.

## 2026-12-22: Homepage runs smoother on low-end devices

The hero animation now adapts to the device instead of assuming a fast one, with the same picture everywhere.

- Capable devices keep the moving strands at a capped frame rate and resolution. Low-end hardware, data saver and reduced motion keep the identical static strands, and a device that cannot hold the frame budget switches to them automatically.
- The strands pause while you scroll, the sticky header drops its backdrop blur on touch screens, and below-fold sections render as you approach them.

## 2026-12-22: Agents page: approvals first, then the fleet

Pending task, proxy and minted-credential approvals now sit at the top of Agents, above agent cards or a table, with detail in a drawer.

- Needs you cards gather approvals from every environment in the workspace, so deciding no longer means hunting through Secrets. The strip disappears when nothing is waiting.
- Agent cards show state, 7-day activity, scope and waiting count, with search and All, Active, Suspended and Waiting filters. A table view covers larger fleets.
- Opening an agent slides in a drawer with activity, project access, MCP setup, proxy, minted and egress receipts, and the danger zone.

## 2026-12-22: 3 free agents on Envi Cloud, unlimited on Team

The free plan now includes 3 agents per workspace, matching the pricing page. Team, pay as you go with a saved card, and self-hosted instances have no agent limit.

- The Agents page shows free-plan usage (for example, 2 of 3 free agents). At the limit, New agent offers an upgrade to Team instead of the create form.
- Revoking or deleting an agent frees its slot. Workspaces already over 3 agents keep using them; only creating another waits for an upgrade or a freed slot.

## 2026-12-22: The homepage now says what Envi is for: agents

Secrets manager for your agents and your team. Secrets your agent can use, never see in chat. The landing page leads with agent identity, approvals and receipts.

- New hero and product walkthrough: each agent gets an identity, tasks are approved on a card, and every use leaves a receipt.
- The protection section now covers the secret proxy, minted credentials and the egress allowlist. Pricing states 3 free agents on Individual and unlimited agents on Team.

## 2026-12-22: Minted credentials: short-lived GitHub and AWS access for agents

Instead of handing an agent a long-lived key, Envi mints a scoped credential that expires within an hour.

- A manager adds a mint policy in Secrets for a GitHub App or an AWS role, with an exact scope: repositories and read/write permissions, or non-wildcard actions and resource ARNs. Provider config is sealed to the server key by explicit opt-in.
- Scope outside policy, or production without explicit allowance, shows an approval card in Secrets (allow once, always allow, deny). Every mint leaves a receipt naming agent, provider, scope and outcome, never a value.
- Active mints are listed with expiry and can be revoked. GitHub tokens are deleted immediately; AWS sessions cannot be invalidated early, so their short expiry is the control. New envi_mint MCP tool and envi mint CLI command.

## 2026-12-22: Egress allowlist for approved agent tasks

An approved task declares the destinations it may reach. A new destination asks again, and other destinations are blocked for clients honouring proxy settings.

- Declare destinations per task with ENVI_AGENT_TASK_EGRESS as exact host:port pairs. They appear on the approval card and in the approved-task list in Secrets.
- The CLI runs a local filtering proxy for the task and receipts allowed and blocked calls. Raw sockets and clients ignoring proxy settings can bypass it: this is layered enforcement, not a firewall.

## 2026-12-22: Secret proxy: agents use API keys they never see

An agent calls an API through Envi, Envi attaches the secret server-side, and only the response comes back.

- Opt one secret in for one agent with a policy: allowed host, methods and path prefix, header template, rate limit, and an explicit production allowance. Everything else is denied by default.
- A request outside policy shows an approval card in Secrets (allow once, always allow, deny), and every call leaves a receipt naming the agent, secret, destination and outcome, never a value.
- New envi_proxy MCP tool and envi proxy CLI command. Private, loopback and metadata addresses are refused and redirects are not followed.

## 2026-12-22: Task approvals bind to the code, not the command name

An approved agent task now carries a fingerprint of what it runs. Change the code and Envi asks again before secrets move.

- Starting an agent task fingerprints the command and working tree. A new task, changed code, a new secret, or any production run shows an approval card in Secrets: allow once, always allow this exact code, or deny.
- Approved tasks are listed in Secrets with their secret names and can be revoked in one tap. A denial is remembered for that exact code, so a refused task does not keep asking.
- Project managers get an email when a task needs a decision, naming the agent, command and secret names, never a value.

## 2026-12-21: Docs, redesigned

The documentation home now opens with a hero, start-here cards and section tabs, with search in the top bar.

- New docs home: hero with a terminal preview, Start here and Run your secrets card grids, and a why-teams table.
- Section tabs (Get Started, Concepts, Guides, Self-Hosting) under the top bar, and a search pill that jumps to the sidebar filter.
- Cards, tables and code blocks got the same rounded, bordered treatment across every page.

## 2026-12-21 · v1.12.0: Envi Agents and Vercel sync

Let an agent request the keys your app needs, fill them in Envi and sync the environment to Vercel.

- Connect agents through MCP, review requests by environment and preview approved tasks.
- Set access deadlines for agents and collaborators or suspend access manually.
- Import selected Vercel projects and variables. Enable sync and optional redeploys per target.
- Push once with `envi vercel push` using your existing Vercel CLI session.
- Switch projects in the sidebar and review pending requests from Overview.
- Refresh the pre-commit check with `envi hooks install` to inspect staged env files.

## 2026-12-21: Vercel setup guide

Open the guide from Integrations to connect a team, sync a Preview environment or push once from the CLI.



## 2026-12-21: Manage agents without leaving the roster

Create and edit agents in centered dialogs while keeping your place on the Agents page.

- Search projects when creating an agent.
- Review permissions and copy one-time keys in focused dialogs.

## 2026-12-21: Review Vercel changes by environment

Choose a linked project, review missing variables and control sync for Development, Preview and Production separately.

- Paste a Vercel team URL or enter the slug. Add newly shared projects without reconnecting.
- Select missing variables by name and import them without exposing values in the browser.
- Check recent sync results and review changes made in Vercel before resuming sync.
- Retry a failed redeploy without repeating successful variable updates.

## 2026-12-21: Review agent requests from your dashboard

See pending requests on Overview, compare agent permissions in Access and review activity by agent.

- Retry a temporary account error without repeating sign-in.
- Open forms in compact centered dialogs, with a full-height editor for secret entry and import.
- Enter email and authenticator codes in a focused six-digit dialog.
- Connect Vercel projects and configure sync per environment.
- Set access deadlines and pause collaborators or agents.
- Switch dashboard views faster and load workspace counts in one request.
- Simplified the Vercel card to a single Connect action.
- Scan agent names and last use in a borderless roster with clearer typography.
- Open an environment directly from Overview or switch environments in one click.
- Switch projects from the sidebar.
- Retry failed project loads without seeing an empty workspace.
- Review the target environment and secret before approving a request.

## 2026-12-21: Time-limited access for collaborators and agents

Give people and agents an optional access deadline, or pause and restore their access manually.

- Choose 30 minutes, 40 minutes, 1 hour, or a custom duration. Collaborator invitation timers start on acceptance.

## 2026-12-21: Push secrets from the CLI to Vercel

Use envi vercel push with your existing Vercel CLI login and linked project.

- Choose the Vercel environment explicitly and preview which variable names would be sent.

## 2026-12-20: Vercel project and environment sync

Connect selected Vercel projects, import them into Envi, and enable sync for each environment.

- Vercel can redeploy a linked target after its managed variables change.

## 2026-12-20: Envi support page

Find documentation, report problems and get directions for private support.



## 2026-12-20: Envi integration policies

Added an End User License Agreement and Privacy Policy for the Vercel integration.



## 2026-12-20: Integration availability

The catalog adds Pxxl, uses platform logos, and marks each integration Coming soon.



## 2026-12-20: Integrations grouped by purpose

Find Vercel first under Deployment platforms, and GitHub Actions and Docker under Workflows.



## 2026-12-20: Discover agent requests and preview tasks

Envi MCP lists previously declared keys and explains which approvals and tasks are available.

- Preview tasks without starting a command. See setup and rotation information for requested keys.

## 2026-12-20: Envi MCP loads instructions on connection

Agents receive current setup guidance whenever the MCP server starts.

- The identity check reports when the installed tools need updating.

## 2026-12-20: Underlined project tabs

An orange underline follows the active project tab.

- The tab label stays visible as the underline moves.

## 2026-12-20: Bulk actions for agent requests

Save all entered values together or select individual requests in Secrets.

- Dismiss selected requests in one confirmation while keeping saved secrets.

## 2026-12-20: Theme and agent task preferences

Choose System, Light or Dark in Settings. Quick theme switches remain on the homepage and docs.

- Newly filled requests allow the current agent session to use the secret when project tasks are enabled. Turn this off in Settings under Agents.

## 2026-12-20: Setup guides for requested secrets

Expand an agent’s guide in Secrets to see what a variable does and where to get its value.

- Read setup instructions alongside the value field without leaving Secrets.

## 2026-12-20: Optional agent requests

Agents can mark environment variables as optional in Secrets.

- Optional values stay visible without blocking readiness or approved tasks.

## 2026-12-20: A clearer workspace

Find project permissions and missing secrets directly below the selected agent.

- Create agents from the page header and expand MCP setup to inspect the prompt.
- Updated navigation, forms and tables across light and dark themes.

## 2026-12-20: Connect projects from the Agents dashboard

Open Connect project to choose a project and its permissions in one dialog.

- Create a cloud project from the same dialog when you need one.

## 2026-12-20: Local development with envii

Run make dev to preview dashboard and API changes with a local database and a separate CLI session.

- Run make dev-cli to rebuild envii after changing the CLI.

## 2026-12-20: Smoother page transitions

Envi applies your theme before the first paint and animates the logo while pages load.

- Featured integrations now show the Cloudflare Workers, GitHub Actions and Docker logos.
- Dashboard, settings, admin, Vault, portal and docs notifications now float above the page and dismiss automatically.
- The active highlight glides between sidebar links and project tabs. Dashboard panels show the Envi mark while their data loads. The logo stays still when reduced motion is enabled.

## 2026-12-20: Faster secret lists

Rotation schedules load together, and refreshing Secrets keeps unfinished agent requests in place.

- Choose a preset, Never, or a custom lifetime when creating an agent key.
- Refresh buttons now use a compact icon across web and desktop.
- Press / to filter secret names and Escape to clear the filter.
- Agent actions now confirm when a change is saved.

## 2026-12-20: Project connections for agents

Have an agent create environments and request missing keys directly in Secrets.

- Fill placeholders without copying a dotenv file. Approve individual values for a session’s development or deployment tasks.

## 2026-12-20: Envi Agents

Connect coding agents over MCP with a separate identity and named secret grants.

- Create roles, approve operations, rotate keys and review activity under Dashboard → Agents.
- Run envi mcp with an agent key. Check GitHub workflow status without returning the token.

## 2026-12-20: A refreshed Mac interface

The Mac app now shares the dashboard’s icons and typography.

- An ember dot marks the selection in the sidebar, command menu and menu-bar panel.
- The overview rearranges its four figures into two rows in narrower windows.

## 2026-12-20: Git checks the staged .env file

The Envi hook checks what Git will commit and keeps unstaged edits out of the commit.

- Run envi hooks install again to update the hook. Existing hook managers can call envi hooks check.
- Both encrypt and decrypt require --force to replace a separate output file.

## 2026-12-20: New navigation for the homepage and docs

The homepage and documentation now share the dashboard’s typography, controls and icons.

- Open the mobile navigation from the left on the homepage and in the docs.
- Find the same topic icons in the docs sidebar and guide cards.
- Scroll long commands without losing sight of the copy button.

## 2026-12-20: A new sidebar for the dashboard and Vault

On phones and tablets, open the left sidebar to switch pages, visit settings or sign out.

- Switch Vault workspaces and open Envi Cloud or Docs from the mobile sidebar.
- The dashboard and Vault now share typography, buttons and custom icons.
- Project navigation stays in the mobile sidebar so more of the page fits on screen.

## 2026-12-20: A new layout for Envi Vault

Vault brings workspace controls together and gives your records more room.

- New custom icons distinguish workspaces, item types and access controls.
- Sort agency clients by name and search business companies.
- Switch between compact tabs on phones and a sidebar on larger screens.

## 2026-12-19 · v1.11.1: Encrypt .env files you can safely commit

Local projects let Envi hold only the encryption key while your secrets stay in an encrypted file in your repo.

- Create a local project with envi project create <name> --local, or pick Local .env files in the dashboard — Envi stores the key, never the values.
- envi encrypt encrypts .env in place so the file itself is safe to commit; envi decrypt turns it back into plaintext on your machine.
- envi hooks install stops a commit that would include a plaintext .env and offers to encrypt it instead.
- envi run --file .env -- <command> runs your app with the values injected, without writing plaintext to disk.

## 2026-12-19: A calmer dashboard overview

The overview now leads with your workspace numbers instead of repeating the project list.

- Total projects, total secrets and last active sit in one ruled row — no filler text.
- Recent activity and a compact project list use the rest of the page; the full searchable library lives on Projects.

## 2026-12-19: Payments now run on Paystack

Billing checkout and saved-card charges moved from Bachs to Paystack.

- Cards saved through Bachs do not carry over; your next payment saves a card with Paystack.

## 2026-12-19: Review company activity in Envi Vault Business

Company owners can see who invited employees, changed access, revealed a sample login or offboarded a teammate.

- The activity feed also records verified invite acceptance, cancellations, group creation and membership changes.

## 2026-12-19: Try company vaults in Envi Vault Business

Create company vaults, organize test accounts into groups and grant access to fictional samples.

- View, Edit and Manage access are separate vault permissions.
- Invite employees with a verified email code and revoke their company vault access when they leave.

## 2026-12-19: Explore My Vault in Envi Vault Personal

Add fictional logins and notes to a private Personal vault.

- Search your samples, open a note, or reveal and copy a fictional login.
- Invite Viewers and Editors to a Personal shared vault. Shared samples are separate copies.

## 2026-12-19: Save clients and websites in Envi Vault

Use your Envi account to save agency client contacts, domains and website details.

- The Clients page remembers your records when you return.
- Edit a website draft, preview its handoff, and publish a separate snapshot.
- Invite a client by email and copy a reusable handoff link. The client verifies their email before opening the handoff.
- Share sample logins with specific contacts. Each reveal or copy requires a fresh email code.
- Review handoff publication, invitations, login sharing and verified access in Agency Activity.

## 2026-12-19: Preview a website handoff in Envi Vault

Open a sample client portal to find website details, agency support and a shared login.

- The preview uses fictional records and a simulated email check.

## 2026-12-18: A new project library and simpler navigation

Find projects by name or description, then switch between cards and a compact list.

- Open Quick search from the dashboard header or press Cmd or Ctrl + K.
- On phones, open the navigation menu to see every workspace section.
- Scroll through the homepage to see how environments, permissions and the audit log work together. All sample values stay masked.
- Start your first month of Team without a card on a new USD workspace. Pay $4 per month after that.
- Open billing from the homepage banner or visit GitHub beside the theme toggle.
- Compare Envi Cloud Individual, PayGo and Team pricing alongside free self-hosting.
- The Vault preview has clearer category tabs in both light and dark mode.

## 2026-12-14: Free Team month with your card

Adding your card on the billing page starts one free month of Team; after that the saved card is charged monthly. The card number never touches Envi.

- The billing page is just your card and the trial terms: add the card, get Team free for a month, then pay monthly on that card.
- Your card number goes to the payment provider only; Envi keeps just the brand and last four.

## 2026-12-14: Email-first sign-in

Signing in starts with just your email. New addresses choose a password and set up two-step sign-in before their first session; existing ones take an emailed code, then the authenticator only when it's on.

- Type your email first: a new address goes password, emailed code, then mandatory authenticator enrollment; an existing one goes emailed code, then the authenticator only if the account has it.
- No password step for existing users: the emailed code signs in on its own, and accounts without two-step sign-in stop at the code.
- Two-step sign-in is mandatory for every new account, enrolled before the first session exists.
- The sign-in page says whether an address is new so it can route you; that answer reveals account existence and carries nothing else.

## 2026-12-14: A project-first dashboard

Overview lists every project with search and inline creation, each project gets tabs for secrets, access, audit log, insights, and integrations, and every secret row carries its own rotation switch.

- Overview is a searchable project library: cards show the description and environment count, and New project grows inline without leaving the list.
- Inside a project, tabs run Secrets, Access, Audit log, Insights, and Integrations under the context bar.
- The secrets toolbar sorts A to Z, uploads .env files, and holds one Add New menu; each row has a rotation switch plus a rotate-now button wired to the rotation API.
- Access shows each collaborator's role and project scope, and one invite sends to several comma-separated addresses.
- Insights and the audit log are free on every plan; integrations list Cloudflare Workers as coming soon.
- Sign-in provider buttons are full-width labeled rows instead of bare icons.

## 2026-12-14: Secrets rotate themselves

Turn on rotation for a secret and Envi replaces its value with a fresh random one on schedule, or rotate it now with one command.

- `envi rotate KEY` replaces a value at once; `envi rotate KEY --enable --interval 30` turns on rotation every 30 days (`--disable` turns it off).
- Due secrets rotate hourly from the API, audited as secret.rotate with no person attached.
- Each secret carries its own schedule: off and every 30 days unless set.

## 2026-12-14: The CLI now decrypts on your device, not our server

Reads and writes from the CLI open and seal secrets locally with your own key. The server files the sealed boxes without opening them, and your device seals the key for teammates who lack it.

- Pull, push, and run decrypt values on your machine; the sealed boxes are unreadable on the server.
- Opening an environment shares its key with teammates automatically, sealed for each of them.
- Local writes are audited like before, marked as local.

## 2026-12-14: Edit secrets inline, like Infisical

Secret rows edit in place with Save and Undo, a quick-add row takes new secrets without a dialog, and the sidebar reads Secrets, Access, Audit log.

- Clicking Edit turns the value into a field in the row: Save or Cmd/Ctrl+Enter writes a new version, Undo or Escape drops the draft.
- A pinned row under the table adds secrets inline; pasting several KEY=value lines opens the import panel prefilled.
- Sidebar renamed Sharing to Access and Activity to Audit log; the command palette shows shortcut hints.

## 2026-12-14: Richer project cards, creation from Overview

Project cards show each project's description and environment count, and a New project button on Overview means you never visit the Projects page just to create one.

- Project cards show the description and how many environments the project holds.
- New projects take an optional description, shown on the card.
- Overview has a New project button next to the greeting.

## 2026-12-14: No more monospace

The dashboard, site, and docs now use Inter everywhere: keys, values, commands, and code are set in the same typeface as the rest of the interface.

- Secret keys, values, commands, IDs, and code blocks now render in Inter instead of JetBrains Mono.
- Section labels, kickers, and docs group labels are Inter caps.

## 2026-12-14: Projects open into their secrets

The dashboard is project-first now: pick a project and you land on its secrets, with sharing and activity scoped to the same project. No more choosing a project on one page to see its secrets on another.

- Clicking a project opens it straight onto its Secrets page; the sidebar runs Overview, Secrets, Sharing, Activity, then Projects.
- The top bar shows the project you're in with a Switch link back to the list, instead of a project picker on every page.
- Switching projects from the Cmd+K palette enters the new project the same way.

## 2026-12-12: A faster dashboard: palette, loader, smarter secrets

Getting around and adding secrets takes fewer steps: a Cmd+K command palette, an Envi-mark loading animation, one-key sidebar toggle, and an Add secrets panel with environment chips, paste-to-queue and Generate.

- New command palette on Cmd+K (Ctrl+K): go to pages, switch project or environment, add a secret, or copy a key name, all filtered as you type.
- The loading spinner is now the Envi mark: the bar draws once, then the ember dots keep time. Reduced-motion settings show it still.
- Press B to collapse the sidebar to its icon rail and back, anywhere outside a text field.
- Add secrets writes to every environment whose chip is on, queues pasted KEY=value lines at once, fills unguessable values with Generate, and imports .env files without leaving the panel.

## 2026-12-12: Sign in with GitHub

The sign-in page has a working "Continue with GitHub" button. It signs you in through your GitHub account, creating your Envi account on your verified email the first time.

- New "Continue with GitHub" button on the sign-in page, shown where the placeholder was. Google stays a placeholder.
- GitHub sign-in follows the email rules: new verified emails get an account; accounts with a password keep signing in with it.
- Self-hosted instances can turn it on with GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET; users-file instances keep their admin-owned list.

## 2026-12-11: A simpler first sign-in

The sign-in form asks for your email and password together. Your password email now shows a temporary password once; you sign in with it, then choose your own and turn on two-step sign-in.

- The switch-over is on December 16, 2026: we delete the old server key and its escrow copies. Choose your own password and turn on two-step sign-in before then. After that date we can no longer restore access to an account still on its temporary password.
- First sign-in is one guided screen: choose your password, set up your authenticator app, save your recovery key, done. Steps you've already done are skipped.
- One recovery key instead of two kinds of code: it resets a forgotten password and gets you past a lost phone. The ten two-step recovery codes are gone.
- Settings is reorganised into cards, with changes opening in a side panel.
- Email and password are on one form, followed by the emailed code and, when it's on, the authenticator code.
- The link in "Your Envi password" shows a temporary password once, then stops working. Lost it? Choose "email me one" on the sign-in page.
- Before the dashboard, Envi asks you to replace a temporary password with your own and to turn on two-step sign-in.

## 2026-12-10: Passwords, two-step sign-in and a key for every environment

Your secrets are now protected by keys that only your password unlocks, instead of one server key for everyone. Read why in the blog post: envisecrets.com/blog/one-key-was-too-few.

- Sign in with your password, then a code we email you, then (once you turn it on) a code from any authenticator app. Your password never leaves your device: the browser, the CLI and the Mac app run Argon2id over it.
- Each environment and each project's key-value store has its own data key, sealed to each person with access and wrapped for each service token.
- You get a recovery key when you set your password, and ten recovery codes when you turn on two-step sign-in. Forgot your password? Reset it from the sign-in page.
- Settings has your password, two-step sign-in, "remember devices for 30 days" (off by default) and a new recovery key.
- Everyone gets a set-password email once, and is signed out once. Update the CLI with `envi update now`; it asks for your password and the authenticator code when needed, and can remember the computer.
- Service tokens keep working: each picks up its key the first time it's used. Run each one at least once before the switch-over, or make a new one.

## 2026-12-09: Fewer surprise sign-outs

When two requests refreshed your session at the same moment, one of them lost and signed you out. Now both get through.

- The server accepts a refresh token used twice within 30 seconds, as long as the session the first use made is still signed in.
- The CLI picks up a session the Mac app or another envi command just refreshed, instead of saying your session expired.

## 2026-12-08: Ask for access from a cloned repo

Clone a repo with a committed envi.toml, run `envi`, and it offers to ask the project's owners for access. They get an email and approve it in a click.

- Requests show on the Sharing page of the dashboard and the Mac app, for every project you manage. Pick read, write or manage, then Approve, or Decline.
- The person who asked gets an email when they're approved.
- Asking again while a request is open sends nothing new; after a decline, there's a day before they can ask again.
- A command refused for lack of access now says to run `envi` in the project's folder to ask.

## 2026-12-08: Just type envi

Run `envi` on its own: it signs you in if needed, then shows the project, the environment and what to do next. No command needs `envi auth` first any more.

- `envi switch <name>` changes environment; `envi env` lists them, `envi env create <name>` and `envi env delete <name>` add and remove them. Commands take `--env <name>`. The old `origin` words still work.
- `envi mod` opens the secrets in your own editor (`$EDITOR`, nano or vi). Save and close to push; a mistake reopens the editor with the problem at the top.
- `envi run`, `envi pull` and plain `envi` warn about keys another environment has and this one doesn't.
- A self-hosted instance prints its own install line, which installs envi pointed at that server. Installing from envisecrets.com points it back at Envi Cloud, and `envi auth` no longer asks which server.
- Every error now ends with the command that fixes it.

## 2026-12-07: Install Envi for Mac from the terminal

`curl -fsSL https://install.envisecrets.com/desktop.sh | sh` installs the Mac app and opens it, without macOS asking you to allow it first.

- The download page shows this command instead of a download button.
- `envi desktop` prints the command when the app isn't installed.

## 2026-12-06: Envi for Mac, and envi desktop

A Mac app with a menu bar panel and a window, downloadable from envisecrets.com/download. It keeps itself up to date.

- Press `⌥⌘E` in any app to find a secret and copy it; the clipboard clears after 30 seconds.
- The window does everything the dashboard does, plus Compare (secrets missing or different across environments) and a `⌘K` command menu.
- Pages show what they loaded last at once and refresh in the background; a teammate's change appears within seconds. Offline, a crossed-out cloud shows and the last data stays on screen.
- The app checks for updates on its own and offers a restart when one is downloaded, or use Envi > Check for Updates.
- `envi desktop` opens the app, or tells you where to download it.
- Deleting a secret now moves the environment's revision forward, so other clients see the change.

## 2026-12-06: A new logo

Envi's mark is now KEY = •••: the equals sign of a .env line, with the value side hidden behind the three dots Envi shows for a secret.

- The bar is black on light backgrounds and white on dark ones; the three dots are the only colour, in an ember gradient.
- New favicon, app icons and wordmark across the website, the dashboard and the docs.
- The website, dashboard and docs now use the logo's colours: black and white, with the ember orange as the one accent. Dark mode is true black.
- A new homepage look: a framed grid, square buttons, one ember-highlighted word per heading, product shots on ember panels, and a new section on where secrets end up without Envi.
- Sign-in is simpler: your email first, then GitHub and Google (coming soon) as icons; the CLI install command moved beside the form.
- Dashboard dialogs now slide in from the right and slide back out when closed.

## 2026-12-03: Add several secrets at once

The dashboard's Add secret dialog now takes as many secrets as you like and saves them together.

- Type a key and value, press Add (or Enter), and the pair joins a list; save the whole list with one click.
- Click a queued key to edit it, or remove it before saving. Keys that already exist are marked, since saving replaces them.
- A pair left in the fields is saved too, and closing the dialog asks before discarding anything unsaved.

## 2026-12-02: Security hardening

Fixes from a security review of the API, the web app and the installers. Nothing changes for normal use.

- Project names in invitation emails are escaped, so a name can't inject HTML into someone's inbox.
- Starting a CLI sign-in, approving one, refreshing a session and exchanging an API key are now rate limited.
- A single secrets write takes at most 1000 keys and 64 KiB per value, and is written in one transaction.
- Service tokens work only on the secrets routes, and a write API key can't manage access, credentials or billing, including on any route added later.
- A write service token can now delete secrets, not just set them.
- Every API error has the same `{code, error}` shape, and too many attempts at a login code answers 429.
- The self-hosted installer escapes the admin email it writes to the users file, and only fetches the instance installer over HTTPS.

## 2026-12-02: A new logo

Envi has a new mark: a yellow folded e beside the envi wordmark.

- The site, docs, Envi Cloud dashboard, favicons and app icons use the new logo in light and dark mode.

## 2026-12-01: Sign-in page holds only GitHub for now

The Google placeholder is gone; the sign-in page holds a single disabled GitHub button until OAuth is wired up.

- Removed the Google sign-in placeholder. GitHub stays as a disabled Soon button above the email code form.

## 2026-12-01: Welcome screen for new sign-ups

New accounts land on a setup page: install the CLI, sign it in, and optionally add a payment method for a free first month of Team.

- After sign-up you see install and `envi auth` commands with copy buttons. Skip finishes setup and takes you to the dashboard.
- Adding a payment method starts the Team plan with the first month free. The welcome screen never shows again, on any device.

## 2026-11-30 · v1.8.0: envi get, envi set and envi delete

Read, change or remove one secret from the terminal, without pulling a `.env` or opening the dashboard.

- `envi get KEY` prints just the value, so `$(envi get DATABASE_URL)` works in scripts. It works in CI with only a service token, like `envi run`.
- `envi set KEY=value` adds or updates secrets and leaves the rest alone. `envi set KEY` on its own asks for the value without showing it, or reads it from a pipe, so it never lands in your shell history.
- `envi delete KEY` removes secrets after asking; `--yes` skips the question.
- All three take `--origin`, and writing to a production origin asks first.

## 2026-11-26: Installer warns when an old envi shadows the new one

The install script now tells you if another `envi` earlier on your PATH will keep running instead of the copy it just installed.

- `curl -fsSL https://install.envisecrets.com | sh` (and `install.ps1` on Windows) warns with the shadowing copy's path instead of reporting success while `envi` still runs an old, possibly broken, npm or bun install.

## 2026-11-26 · v1.7.0: Send secrets to Cloudflare Workers

`envi workers` puts an origin's secrets on a Cloudflare Worker through your own wrangler, and runs `wrangler dev` with them, so there is no `.dev.vars` to keep in sync.

- `envi workers push` sets the origin's secrets on the Worker. Values go to wrangler on standard input, never in a file or an argument.
- `envi workers dev` runs `wrangler dev` with the secrets in its environment and nothing written to disk.
- `envi workers deploy` pushes, then runs `wrangler deploy`.
- `envi workers status` compares the names in Envi with the Worker's, and `envi workers delete <key>` removes one.
- A `[workers]` table in `envi.toml` maps each origin to a wrangler environment. Production asks before sending; `--yes` skips the question in CI.
- Names already in `[vars]` are skipped with a warning, `--prune` deletes secrets that aren't in Envi, and `--dry-run` shows the changes without sending anything.

## 2026-11-19 · v1.6.0: Self-hosted first, with Envi Cloud next to it

Envi is now made to run on your own server first. The hosted dashboard is Envi Cloud, at cloud.envisecrets.com, and it keeps its free tier and paid plans.

- envisecrets.com now shows how to install your own instance and the CLI.
- The dashboard moved to cloud.envisecrets.com. Old links, including invitations, take you there. Sign in once more, since sign-ins belong to the old address.
- Nothing changes for the CLI or CI: the API stays at api.envisecrets.com.
- `envi auth` asks whether you sign in to Envi Cloud or your own instance, and remembers the answer. `envi auth --cloud` or `envi auth --url <api-url>` skip the question.

## 2026-11-19: The shell hook is gone

Loading secrets when you cd into a folder is removed. `envi run -- <command>` does the same job for one command, with nothing left in your shell afterwards.

- `envi hook`, `envi allow`, `envi deny` and `envi reload` are removed.
- If you installed the hook, update the CLI with `envi update now`. The next shell you open takes the hook out of its startup file, with one line saying so.
- The install script no longer asks about the hook.

## 2026-11-14 · v1.5.0: Self-host Envi on your own server

Envi now runs on a server you own, with everything free: no billing, no email provider, no limit on people or projects. One command installs it.

- Install an instance with `curl -fsSL https://install.envisecrets.com | sh -s instance`. The same link still installs the CLI.
- Choose how people reach it: a domain with HTTPS from Let's Encrypt, a domain behind the reverse proxy you already run, or the server's IP on a private network.
- Docker keeps the instance to itself on two private networks. Postgres and Redis open no ports on the server. pm2 is there for servers without Docker.
- People sign in with an email and password. The admin adds people on the new Users page, gets a password to hand them, and picks which projects each one sees.
- A forgotten password is reset by writing a new one into the users file. Nothing is emailed.
- `envi set-url <api-url>` points the CLI at your instance; `envi set-url --reset` points it back at Envi Cloud.
- `envi-instance` looks after the server: status, logs, restart, backups and updates.

## 2026-11-12: A faster API, closer to you

The API moved to Cloudflare Workers, with the database on Neon and a Redis cache on Upstash. Nothing changes for you: the same address, the same CLI, the same data.

- api.envisecrets.com now answers from Cloudflare's network instead of a single server.
- The docs now live at docs.envisecrets.com, served by the same site as the dashboard.
- install.envisecrets.com is served by Cloudflare too.
- The npm package is no longer maintained. Install and update the CLI with the install script, which also works in Docker images and CI.

## 2026-10-13 · v1.3.0: Copy secrets to the clipboard

`envi copy` puts secrets on your clipboard without writing a file.

- `envi copy` copies every secret as .env lines; `envi copy KEY` copies one value.
- `envi copy --single` lets you pick one from a list.

## 2026-10-02 · v1.2.0: Delete a local .env safely

`envi clean` deletes your local .env only once Envi already holds the same secrets, so nothing is lost.

- `envi clean` checks the server first and refuses if the file and the server differ.
- `envi push --clean` pushes, then deletes the file.
