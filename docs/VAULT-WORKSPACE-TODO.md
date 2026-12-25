# Vault workspace first build

> **Replaced.** Kept as a record of the earlier Vault in this app. The current one is
> [envilabs/envi-vault](https://github.com/envilabs/envi-vault).

- [x] Add the Vault-only web route and responsive workspace shell. Verify direct entry on the Vault host and on localhost, and check that the existing Envi routes still resolve.
- [x] Add the workspace switcher with sample Personal, Business and Agency workspaces. Verify keyboard operation, navigation state and refresh behavior.
- [x] Build the Agency Clients index with sample clients, website counts, search and client details. Verify that it appears only in Agency and has a clear empty search state.
- [x] Check the full flow at mobile and desktop widths. Run typecheck and tests, and record the preview URL and remaining integration work.

## Verified

- Open the workspace at [vault.localhost:3101/app](http://vault.localhost:3101/app) or [localhost:3101/vault/app](http://localhost:3101/vault/app). The existing homepage and handoff demo still respond.
- Tested at 320px, 390px and 1440px. Keyboard switching, search, empty results, detail links, refresh and the Agency-only client view passed. The full web suite passed 161 tests with a test-only session secret. Typecheck and lint for the changed files passed.
- The workspace data is fictional and read-only. Shared API integration, authenticated authorization and production hostname deployment are pending.

## Add clients and websites

- [x] Map Envi session handling, ownership checks and database migrations.
- [x] Add Vault-only storage and authenticated API routes. Verify persistence and denial across accounts.
- [x] Wire the Agency Clients page to the API and add client and website forms. Verify validation, successful saves and reloads.
- [x] Run the server and web checks and record what needs to be deployed.

### Verified in this pass

- Applied migration 025 to a disposable PostgreSQL database. Both new tables were created.
- Tested the authenticated API and web flow against PostgreSQL at 390px and 1440px. A client and website survived a page reload. Signed-out and different-account visits could not access saved records. Invalid domains and dates, unsafe link schemes and duplicate domains were rejected.
- Server tests passed (213), web tests passed (161), and typecheck and lint passed for the affected code.
- One private agency workspace per signed-in person is available in this slice. Deployment requires applying migration 025, releasing the updated Envi API, and then releasing the web app. Production and the separately deployed fictional handoff were not updated.

## Website detail, preview and publication

- [x] Map the current website fields and decide what goes into the published snapshot.
- [x] Add separate draft and published data paths. Verify ownership, stale revisions and snapshot stability in the API.
- [x] Build website detail and draft editing. Verify saving and reopening on mobile and desktop.
- [x] Add draft preview, publish and published view. Verify the published view stays unchanged until republishing.
- [x] Run migration, server and web checks. Record deployment and client access status.

### Website handoff verification

- Open a website from its client details in [Vault](http://vault.localhost:3101/app). Edit the draft, open Preview draft, then choose Publish handoff. Published displays the stored snapshot. Saving a second draft leaves that snapshot unchanged until Publish changes succeeds.
- Verified both flows at 390px and 1440px using the existing web session proxy, local Envi API, and PostgreSQL. Checked ownership, concurrent edits, stale publish requests, replay of the same publication and exclusion of private contact fields.
- Migration 026 applied to a disposable database. All 214 server and 161 web tests passed. Typecheck and lint for the affected code passed.
- Apply any pending Vault migrations in order before rollout and release the updated API before the web app. Published snapshots are owner-only until invited client access is connected. The live fictional handoff has its own deployment.

## Client invitations and portal access

- [x] Map Envi email delivery and choose the Vault portal session boundary.
- [x] Add site-scoped invitations, verified access and revocation. Verify wrong recipients, forwarding, expiry, replay and scope.
- [x] Add invite management and a stable WhatsApp-ready URL to the website detail page. Verify that changing the draft leaves the portal on its published snapshot.
- [x] Build the client portal and verify the phone flow with a test inbox and a fresh browser.
- [x] Test the migration and run the web and API test suites. Record what needs deployment.

### Client portal verification

- On a published website, the Published view lists invited contacts and exposes Copy link. Inviting sends the same website link by email. Resending keeps the URL stable. Revoking removes the contact and their sessions without changing the URL.
- The phone workflow passed with a test inbox and a fresh browser. Forwarding alone yielded the verification screen. Only the invited address received a code. Reopening in the verified browser showed the published snapshot, including published updates and excluding draft edits. Reload after revocation required verification again.
- API checks covered wrong recipients, code replay, per-site session scope, expiry, a revoked code after re-invitation, and unauthorized owner actions. Applied migration 027 to a disposable PostgreSQL database. All 215 server and 161 web tests, typecheck, and targeted lint passed.
- For production, apply pending Vault migrations through 027, release the existing API with its mailer configured, then release the Next.js worker with the Vault hostname. This test run used a local inbox and did not send customer email or change production.

## Sample shared logins

- [x] Map the published handoff, verified session and invitation boundaries.
- [x] Add agency-only sample login records and explicit contact grants. Verify that publication alone never shares a login.
- [x] Add step-up verification for reveal and copy. Verify scope, expiry, replay and revocation.
- [x] Add agency sharing controls and client Reveal, Hide and Copy flows. Verify on a phone with a test inbox.
- [x] Apply the migration in a disposable database and run the API and web checks. Record deployment status.

### Shared login verification

- In a website's Logins view, add a sample login and select a named invited contact to share it. Newly added records show Agency only. Stop sharing removes just that contact's grant.
- Verified at 390px with an isolated test inbox. A published handoff showed no logins until a grant existed. Reveal and Copy each required a fresh email code, Hide masked the value, and Copy put the fixture password on the clipboard without revealing it on screen. Stopping the share removed the login on the next portal load.
- API tests covered contact isolation, purpose and browser-session binding, spent and expired challenges, and revocation followed by regranting. Migration 028 applied in a disposable PostgreSQL database. All 217 API and 161 web tests passed, along with typecheck and targeted lint.
- This is a fixture-only feature. Agency forms accept a label and store no real credentials. Deployment requires pending Vault migrations through 028, the API with email delivery, and the web worker. No production deployment or customer email occurred in this pass.

## Agency activity log

- [x] Map publication, invitations, grants and verified login actions to audit events.
- [x] Add Vault-only activity storage and an owner-scoped read endpoint. Verify that events contain only approved metadata.
- [x] Record successful changes and verified login actions. Verify failed requests, replays and cross-account access.
- [x] Build the Agency Activity page and verify it on phone and desktop.
- [x] Apply the migration in a disposable database and run the API and web checks.

### Agency activity verification

- Open Activity from an Agency workspace. The feed records publishing, invitation delivery requests accepted by the mail provider, invitation revocation, sharing, stopping a share, and successful reveal or copy authorization. Copy authorization records the server granting access, not the final clipboard write.
- The activity table stores an event type, website ID, timestamp, and the applicable contact, login ID or revision. No password, verification code, session token, or request payload is recorded. Website and login names are read from their source records for display.
- Tested at 390px and 1440px with a local API, PostgreSQL and a test inbox. Confirmed event order, website links, older-page loading and the absence of passwords. API checks covered owner isolation, failed delivery and verification, no-op publication and sharing, and both revocation types.
- Migration 029 applied in a disposable database. All 218 API tests and 161 web tests passed, along with typecheck and targeted lint. The homepage and standalone handoff preview still respond.
- Production rollout requires applying pending Vault migrations through 029 and deploying the existing API and web app. The migration starts collecting new events after rollout.

## Personal vault with fictional records

- [x] Read the Personal spec and define the private sample-data slice.
- [x] Add Personal-only storage and owner-scoped API endpoints. Verify sample data and account isolation.
- [x] Build the Personal vault list, login and note details, and sample creation. Verify mobile and desktop flows.
- [x] Apply the migration in a disposable database and run the API and web checks. Record the local preview and deployment status.

### Personal vault verification

- Choose Personal in the workspace switcher, or open [My Vault](http://vault.localhost:3101/app?workspace=personal) with the updated local API. This slice includes My Vault, a login/note catalog, item search and type filters, masked password reveal/copy, and sample removal.
- The database stores only the owner's sample selection. The API accepts catalog keys and does not store supplied passwords or note text. Fictional note bodies appear only when their owner opens a note. Personal uses separate tables and API routes from Agency.
- Verified with PostgreSQL at 390px and 1440px. Creation, reload persistence, note detail, search, filtering, reveal, hide, clipboard and removal passed. Confirmed owner isolation and that the existing Agency Clients and Activity screens still open.
- Migration 030 applied to a disposable database. All 219 API and 161 web tests passed. Typecheck and targeted lint passed. There was no staging or production deployment.

## Personal shared vaults

- [x] Map Personal sharing, verified Envi identity and Viewer/Editor permissions.
- [x] Add shared vault storage, invitations and role checks. Verify forwarding, ownership, revocation and cross-vault isolation.
- [x] Build shared vaults, invitation acceptance and explicit sample sharing in Personal. Verify the owner, Viewer and Editor flows.
- [x] Apply the migration in a disposable database and run the API and web checks. Record deployment status.

### Personal shared vault verification

- In Personal, open Shared vaults and create a vault. Invite a Viewer or Editor. The recipient signs in with the invited Envi address and enters the eight-digit code from the test inbox.
- Viewers can read shared samples. Owners and Editors can add and remove copies from their own My Vault. Only owners manage invitations and revoke access. Adding or removing a shared copy does not change the private original.
- Verified at 390px and 1440px with a local API and test inbox. Covered invitation identity, expiration, replay, explicit copying, role checks, cross-vault item IDs, revocation and the original Agency entry point.
- Migration 031 applied to a disposable PostgreSQL database. All 221 API and 161 web tests passed. Typecheck and targeted lint passed. Agency implementation was untouched, and there was no staging or production deployment.

## Business vaults and group access

- [x] Map company ownership, group membership and vault permissions from the spec.
- [x] Add isolated Business storage and access checks. Verify company isolation and roles with separate accounts.
- [x] Build the Business workspace views for vaults, people, groups and access. Verify with fictional records on phone and desktop.
- [x] Apply the migration in a disposable database and run the API and web checks. Record the remaining scope and deployment status.

### Business verification

- Choose Business in the workspace switcher, or open [Business](http://vault.localhost:3101/app?workspace=business) with the updated local API. Create a company, add existing test accounts, create groups, and grant access to company vaults.
- View reads fictional items. Edit adds and removes samples and includes View. Manage access can review and revoke View and Edit grants. Only the company owner can issue grants and manage the staff roster and groups.
- Verified with separate accounts at 390px and 1440px. Group and direct grants, revocation, company isolation, and the Personal and Agency entry points passed. The API also verifies that management alone cannot reveal a sample and company records survive removal of the owner account.
- Migration 032 applied to a disposable database. All 222 API tests and 161 web tests passed, along with typecheck and targeted lint. Neither staging nor production was deployed.
- This slice adds existing test accounts directly. Employee invitations, owner transfer and recovery, Business audit, billing and real credential storage remain future work.

## Business employee invitations and offboarding

- [x] Map employee enrollment, verified identity and company-scoped revocation.
- [x] Add Business invitations and verified acceptance. Verify wrong accounts, wrong codes, expiry, replay and cancellation.
- [x] Connect the Business People page and invite acceptance. Verify that offboarding removes direct and group access using the same signed-in session.
- [x] Apply the migration in a disposable database and run API and web checks. Keep production and staging unchanged.

### Verified employee enrollment

- In Business → People, owners can send, resend or cancel invitations. An emailed code expires after seven days. The recipient must sign in as the invited address and spend that code to join. No vault grants come with acceptance. The earlier direct-add API has been removed.
- Offboarding removes the person's company membership and cascades to group memberships and direct grants. The same signed-in account cannot use the company's next vault read, reveal or edit request. Re-inviting the person starts with no old grants. Other Envi sessions and data stay available.
- Verified at 390px and 1440px using a local API and test inbox. API checks covered wrong accounts and codes, cancellation, expiry, concurrent acceptance and replay, direct and group access, and re-invitation. Migration 033 applied to a disposable PostgreSQL database.
- All 223 API and 161 web tests passed. Typecheck and targeted lint passed. Agency and Personal implementation were untouched. No staging or production deployment or external email took place.

## Business activity log

- [x] Map Business invitation, membership, grant and reveal events to a metadata-only record.
- [x] Add owner-scoped activity storage and reading. Verify company isolation, pagination and the metadata fields.
- [x] Record successful actions. Verify failure, replay and offboarding paths with fictional data.
- [x] Build Business Activity and verify the feed on desktop and phone.
- [x] Apply the migration in a disposable database and run the API and web checks. Keep staging and production unchanged.

- Open a company in Business and select Activity. The owner sees the newest 50 actions and can load earlier entries. Employees and delegated vault managers have no company activity access.
- Successful invitation sends, cancellations, verified acceptances, group creation and membership changes, grants, revocations, login reveals and offboarding are recorded. Entries start when activity recording is enabled. Passwords, invitation codes, session tokens and request bodies are excluded.
- Verified with fictional accounts at 390px and 1440px, including owner scoping, event details, pagination and access after offboarding. Migration 034 applied to a disposable PostgreSQL database.
- All 224 API and 161 web tests passed, along with typechecks and targeted lint. Work was local to Business, with no staging or production deployment.

## Fake-data staging rollout

- [x] Isolate the Vault release and identify staging-specific web, API, database, and mail resources.
- [x] Configure staging host routing and invite links. Verify all generated links stay on staging.
- [x] Apply pending Vault migrations to the isolated database and deploy the staging API and web app.
- [x] Verify Agency publication, verified handoff and revocation with fictional data.
- [x] Verify Personal private and shared vaults, Viewer and Editor permissions, and revocation.
- [x] Verify Business verified invites, group access, reveal, offboarding, and Activity.

- Staging workers are separately named and use an isolated Neon database, signing secret, and captured inbox. The staging API returns 404 for billing and uses no production credentials or routes.
- Applied Vault migrations 025–034 to the isolated database. The staging web build passed. The isolated release passed 183 API tests and 65 web tests. The shared checkout also passed all 17 targeted Vault, route-contract, and diagram tests.
- Agency email, Agency’s copied portal URL, Personal share email, and Business employee email each use the staging hostname. Mobile sign-in succeeded with a fictional example.com account and a captured code.
- [Staging workspace](https://envi-vault-staging.apienvi.workers.dev/app). The database was provisioned with a December 22 expiry. The persistence pass below removed it.
- Hosted browser checks passed at phone and desktop widths. Agency covered stable links, forwarding, draft isolation, republishing, fresh codes for sample reveal and copy, revocation and Activity. Personal covered verified invitations, Viewer and Editor access, private originals and revocation. Business covered verified invitations, direct and group access, sample reveal, offboarding in active sessions and paginated owner-only Activity.
- Production and billing were untouched. Staging captured all mail without external delivery.

## Persistent fake-data staging

- [x] Back up the isolated staging database and verify recovery of all three workspaces and the test inbox.
- [x] Give the staging Worker a dedicated database login and verify sign-in and inbox delivery.
- [x] Claim the existing staging project under a user-owned Neon organization and confirm the expiry is removed.
- [x] Verify all three hosted workspaces, existing fictional data, and the test inbox after the claim.

- Restored a private PostgreSQL snapshot into a disposable local database and checked Agency clients and publications, Personal items and shared vaults, Business companies and activity, and captured messages.
- Switched only the staging API Worker to a dedicated PostgreSQL login. Verified fresh staging web sign-in, inbox delivery, and Agency, Personal and Business reads through the deployed web proxy. The staging billing route still returns 404.
- Neon confirmed the transfer of the original project into the owner’s organization. The owned project has no expiry. Neon rotated the database credential during transfer, and the staging API was rebound to the renewed runtime login.
- Hosted browser checks passed after the transfer with fresh captured sign-in codes. The original Agency client and publication, Personal private sample and shared vault, and Business company and Activity all loaded. Production and billing were untouched.

## Production rollout · 2026-12-20

- Applied migrations 025–034 together and confirmed all 21 Vault tables. No staging data or staging credentials were transferred.
- Published the isolated Vault build on the shared envi-web Worker, version `b102b2d8-6b8d-4dff-a931-4fef4c868b27`. Cloudflare reported 100% traffic. The API already exposed the required routes.
- Verified https://vault.envisecrets.com/app for signed-out Agency, Business and Personal workspaces, the desktop sidebar, mobile drawer, and the Personal sign-in link. Protected list requests returned 401 without a session.
- Authenticated production writes, invitations and mail delivery were not exercised. The sample credential flows remain limited to fictional entries. The separate staging installation was retained.
