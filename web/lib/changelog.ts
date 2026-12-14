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
    date: "2026-12-12",
    title: "Envi Sandbox begins: proofs that replay, stacks that boot isolated",
    summary: "The first slices of Envi Sandbox: a demo stack with five planted bugs, `envi sandbox replay` to prove each bug on clean boots, and `envi sandbox boot` to run any stack on an isolated network.",
    changes: [
      "New command `envi sandbox replay`: boots the Compose stack clean, replays every proof, resets and replays again. A proof counts only when it passes on every boot; the command exits 1 otherwise.",
      "New commands `envi sandbox boot`, `down` and `exec`: boot any stack on one internal network with nothing published, secrets injected from the linked Envi environment, plus a probe container for the commands agents will run. Boot refuses host networking and privileged containers.",
      "Demo eval stack in sandbox/demo: one API with an IDOR, an unauthenticated admin listing, a SQL injection, a secret-leaking debug endpoint and a transfer race, each with a hand-written proof.",
      "Proof format in sandbox/PROOF_FORMAT.md: JSON steps with status, contains and not_contains expectations, plus parallel repeat for races. Replay never prints response bodies.",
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
