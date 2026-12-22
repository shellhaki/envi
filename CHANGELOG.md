# Changelog

What changed in Envi, newest first. The same list is published at https://envisecrets.com/changelog.

## 2026-12-22 · v1.16.0: Self-hosting and secret rotation

- Deploy a separate Envi instance from Cloud to your Boxd account, with initial administrators and contributors.
- Compile the self-host API with Bun 1.5 and run hourly rotation checks outside Cloudflare.
- Manage per-environment rotation, generate secrets of a chosen length, and request changes through MCP revision 7.
- Compact dashboard panels and simplify agent access details.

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
