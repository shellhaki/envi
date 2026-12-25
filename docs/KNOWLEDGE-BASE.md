# Envi knowledge base

Customer-service knowledge base for Envi (envisecrets.com). Plain markdown, suitable for a support chatbot.
Answer from this file only. If something is not covered, say so and escalate instead of guessing.
Never ask a customer to paste a secret value, password or agent key into chat.

## What Envi is

Envi is a secrets manager for your agents and your team. Tagline: "Secrets your agent can use. Never see in chat."
Each AI agent gets its own identity, asks before it runs, and leaves a receipt. Humans manage secrets in the dashboard; agents request names, and values are filled in the dashboard, never pasted into chat.

This file is about Envi Secrets. Envi also makes two other products, with their own docs at docs.envisecrets.com:
- Envi Vault (beta, vault.envisecrets.com): passwords, cards, notes, contacts and secret phrases that only the customer can open.
- Envi Authenticator: sign-in codes, on Mac and on the web at authenticator.envisecrets.com.
One Envi account signs in to all of them. Support can't open or recover what a customer keeps in Vault or Authenticator.

Core pieces:
- Workspaces, projects and environments (development, preview, production) for team secrets.
- Agents with individual keys, per-project permissions, optional access expiry, suspend/resume/revoke.
- Two steps only: an agent requests secrets and the owner fills them; then the agent sends a command plus a plain-English description and the owner approves once or always allows this command. Requests arrive by bell, email and push (on by default, off in Settings). Code changes ask again. Production always asks.
- Receipts and audit activity naming agents, secrets and outcomes, never values.
- Integrations, including Vercel sync, plus CLI and MCP server.
- Self-hosting on your own infrastructure.

## Pricing

- Self-hosted: free. Unlimited people, projects and agents. Data stays on your server.
- Envi Cloud Individual: $0, just you, 3 agents.
- Envi Cloud PayGo: $0.40 per additional person per month, unlimited agents.
- Envi Cloud Team: first month free, then $4/month, unlimited members and agents.
- Free plan agent limit: 3 active agents per workspace. Revoking or deleting an agent frees a slot. Suspended agents still count. Workspaces already over 3 keep working; only creating another agent waits for an upgrade or a freed slot.

## Getting started

1. Sign up at cloud.envisecrets.com or self-host (see Self-hosting).
2. Create a project and environments.
3. Add secrets in Dashboard → Secrets, or let an agent request the names and fill them there.
4. To connect an agent: Dashboard → Agents → New agent, name it, choose projects and permissions, copy the one-time key, store it as `ENVI_AGENT_KEY` in the MCP client's secret settings, configure the local stdio server `envi mcp`.

## Agents and MCP

- Agents connect through the Envi CLI MCP server (`envi mcp`). The agent verifies itself with `envi_whoami`, lists reachable projects with `envi_connections`, declares needed secret names with `envi_placeholders`, checks `envi_readiness`, and runs approved tasks with `envi_task`.
- The agent sends the exact command and a description of what it does; the owner approves once or always allows this command from the bell beside their profile (email/push too, on by default). Changed code, new secrets and production runs ask again.
- The fingerprint does not cover ignored files such as `node_modules`, files outside the working tree, or changes while a hot-reload dev server runs. Keep production secrets out of such tasks.
- Agent access can expire (30 minutes, 40 minutes, 1 hour, or custom). Suspend pauses immediately; resume restores while the deadline is valid. Rotating a key invalidates the old key and disconnects its projects, which must be connected again.
- Agents can't read, write or rotate a secret value directly. Named secret grants and roles were removed in December 2026. A person enters or rotates values in the dashboard.
- If `mcp.update_available` is true, update the CLI and restart the MCP connection.

## Integrations

### Vercel
Connect a Vercel team in Dashboard → Integrations → Deployment platforms → Vercel. Sync starts off; try Preview first. Import up to 25 missing keys at a time, names shown only. Sync applies to the whole source environment, and deleting a managed key in Envi deletes it in Vercel. Conflicts stop sync until resolved with Check sync. Pause per target, or disconnect the team; both sides keep projects and values.
Limits: branch overrides, shared variables, integration-managed values and Vercel Secret variables that cannot be read back are skipped on import.

## Self-hosting

Self-hosted Envi is free and unlimited. Run it on your infrastructure; data stays on your server. The CLI provides update and backup commands. Agents connect the same way, with `ENVI_API_URL` set to your HTTPS API origin.

## Security model, honestly

- Values are encrypted in the database. The server opens one only while it answers a person, token or agent with access. To keep values off our servers, self-host.
- An allowed command receives the real values and could copy them. Allow only code you trust.
- Approval binds to a fingerprint of command plus working tree, not just a command name. Changing code voids "always allow" and asks again. After the agent restarts or a value changes, an always-allowed command asks to unlock its secrets.
- Production is a separate grant and always asks.
- Receipts and cards show names and scopes, never values.
- Known limits: ignored files and out-of-tree files are outside the task fingerprint.

## Common problems

- Agent says a secret is missing: fill it from the bell notification or Dashboard → Secrets.
- Task hangs: an approval card is waiting in the bell. Answer it instead of retrying.
- Agent cannot see a project: check Dashboard → Agents → agent → Project access.
- Key rejected: agent suspended, expired, rotated, or wrong API URL for self-hosting.
- Cannot create a 4th agent: free plan limit. Upgrade or revoke/delete an agent.
- Vercel sync stopped: someone edited a variable in Vercel, or a name already exists. Use Check sync and resolve, then retry.

## Escalation

Escalate to a human when: billing disputes, account lockout, suspected compromise or leaked key (advise suspend/revoke immediately in Dashboard → Agents), data loss, self-hosted instance down, or anything not covered above. Collect workspace name, what the customer clicked, the exact error text without secret values, and whether it is Cloud or self-hosted. Never collect secret values or keys.
