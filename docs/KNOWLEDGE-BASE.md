# Envi knowledge base

Customer-service knowledge base for Envi (envisecrets.com). Plain markdown, suitable for a support chatbot.
Answer from this file only. If something is not covered, say so and escalate instead of guessing.
Never ask a customer to paste a secret value, password or agent key into chat.

## What Envi is

Envi is a secrets manager for your agents and your team. Tagline: "Secrets your agent can use. Never see in chat."
Each AI agent gets its own identity, asks before it runs, and leaves a receipt. Humans manage secrets in the dashboard; agents request names, and values are filled in the dashboard, never pasted into chat.

Core pieces:
- Workspaces, projects and environments (development, preview, production) for team secrets.
- Agents with individual keys, per-project permissions, optional access expiry, suspend/resume/revoke.
- Approval cards: allow once, always allow this exact code/request, or deny. Code changes ask again. Production always asks.
- Secret proxy: Envi attaches an API key server-side; the agent receives only the response.
- Minted credentials: short-lived scoped GitHub App tokens and AWS sessions instead of long-lived keys.
- Egress allowlist for approved tasks, with receipts. Layered enforcement, not a firewall.
- Receipts and audit activity naming agents, secrets, destinations and outcomes, never values.
- Integrations, including Vercel sync, plus CLI, MCP server and desktop app.
- Self-hosting on your own infrastructure.

## Pricing

- Self-hosted: free. Unlimited people, projects and agents. Data stays on your server.
- Envi Cloud Individual: $0, just you, 3 agents.
- Envi Cloud PayGo: $0.40 per additional person per month, unlimited agents.
- Envi Cloud Team: first month free, then $4/month, unlimited members and agents.
- Free plan agent limit: 3 active agents per workspace. Revoking or deleting an agent frees a slot. Suspended agents still count. Workspaces already over 3 keep working; only creating another agent waits for an upgrade or a freed slot.

## Getting started

1. Sign up at envisecrets.com or self-host (see Self-hosting).
2. Create a project and environments.
3. Add secrets in Dashboard → Secrets, or let an agent request the names and fill them there.
4. To connect an agent: Dashboard → Agents → New agent, name it, choose projects and permissions, copy the one-time key, store it as `ENVI_AGENT_KEY` in the MCP client's secret settings, configure the local stdio server `envi mcp`.

## Agents and MCP

- Agents connect through the Envi CLI MCP server (`envi mcp`). The agent verifies itself with `envi_whoami`, lists reachable projects with `envi_connections`, declares needed secret names with `envi_placeholders`, checks `envi_readiness`, and runs approved tasks with `envi_task`.
- Filled is not runnable: a saved value also needs session approval before a task can use it. Approve in Dashboard → Secrets.
- Tasks are configured by the developer in `ENVI_AGENT_TASKS`. Starting a task fingerprints the command and working tree. New tasks, changed code, new secrets, new destinations and production runs show an approval card in Secrets and wait for a person.
- The fingerprint does not cover ignored files such as `node_modules`, files outside the working tree, or changes while a hot-reload dev server runs. Keep production secrets out of such tasks.
- Agent access can expire (30 minutes, 40 minutes, 1 hour, or custom). Suspend pauses immediately; resume restores while the deadline is valid. Rotating a key invalidates the old key and removes grants, which must be reassigned.
- If `mcp.update_available` is true, update the CLI and restart the MCP connection.

## Secret proxy

On by default for known API keys (OpenAI, Anthropic, Stripe, GitHub and similar): saving one creates its proxy policy automatically, agent tasks receive a placeholder, and a local transparent proxy (HTTP_PROXY/HTTPS_PROXY, ephemeral CA trusted only by the task) forwards calls to Envi, which attaches the real value server-side. No code changes. Unknown destinations file an approval card; always-allow creates the policy. Production asks the first time. A manager can opt any secret out in Dashboard → Secrets → Secret proxy, and can still add manual policies for other hosts. Every call leaves a receipt without the value.
Important: default proxying seals a copy of known-provider API keys to the proxy key, so those secrets leave end-to-end encryption; the dashboard states this and offers per-secret opt-out. Only public https URLs on port 443 are called; private and metadata addresses are refused and redirects are not followed. Rotating the secret needs a fresh policy.

## Minted credentials

A manager adds a policy in Dashboard → Secrets → Minted credentials for a GitHub App or an AWS role, lifetime at most one hour, explicit production allowance. Inside policy, minting is silent; outside, an approval card appears. GitHub tokens can be revoked immediately. AWS sessions cannot be invalidated before expiry, so short lifetime is the control. Postgres temporary roles are not minted yet; database passwords use the approved-task flow.

## Integrations

### Vercel
Connect a Vercel team in Dashboard → Integrations → Deployment platforms → Vercel. Sync starts off; try Preview first. Import up to 25 missing keys at a time, names shown only. Sync applies to the whole source environment, and deleting a managed key in Envi deletes it in Vercel. Conflicts stop sync until resolved with Check sync. Pause per target, or disconnect the team; both sides keep projects and values.
Limits: branch overrides, shared variables, integration-managed values and Vercel Secret variables that cannot be read back are skipped on import.

## Self-hosting

Self-hosted Envi is free and unlimited. Run it on your infrastructure; data stays on your server. The CLI provides update and backup commands. Agents connect the same way, with `ENVI_API_URL` set to your HTTPS API origin. The secret proxy and minted credentials need the operator to set `ENVI_PROXY_PRIVATE_KEY`.

## Security model, honestly

- Secrets are end-to-end encrypted by default. The exceptions are default/manual proxy policies for API keys and minted-credential policies, where a copy is sealed to the server key. The UI states this and proxy opt-out is per secret.
- Approval binds to a fingerprint of command plus working tree, not just a command name. Changing code voids "always allow" and asks again.
- Production is a separate grant and always asks.
- Receipts and cards show names, scopes and destinations, never values.
- Known limits: egress is layered, not a firewall; ignored files and out-of-tree files are outside the task fingerprint; AWS minted sessions cannot be killed early; proxy supports HTTP header secrets, not database passwords.

## Common problems

- Agent says a secret is filled but not runnable: approve it for the session in Dashboard → Secrets.
- Task hangs: an approval card is waiting in Secrets. Answer it instead of retrying.
- Agent cannot see a project: check Dashboard → Agents → agent → Project access.
- Key rejected: agent suspended, expired, rotated, or wrong API URL for self-hosting.
- Cannot create a 4th agent: free plan limit. Upgrade or revoke/delete an agent.
- Vercel sync stopped: someone edited a variable in Vercel, or a name already exists. Use Check sync and resolve, then retry.
- Proxy call refused: outside policy, production without allowance, non-https or non-443 URL, or private address.

## Escalation

Escalate to a human when: billing disputes, account lockout, suspected compromise or leaked key (advise suspend/revoke immediately in Dashboard → Agents), data loss, self-hosted instance down, or anything not covered above. Collect workspace name, what the customer clicked, the exact error text without secret values, and whether it is Cloud or self-hosted. Never collect secret values or keys.
