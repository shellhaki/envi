// Bump only when the CLI needs new tools or input fields. Copy changes ship
// immediately on reconnect. Never interpolate account or project data here.
const latestRevision = 7;

const instructions = [
  "On revision 7 or later use envi_rotation with a named grant. Check status first for existing keys. Generate only missing keys. Only rotate locally managed secrets with consent. Wait for approval via envi_requests and retry identical arguments with request. No plaintext is returned.",
  "Start with envi_whoami. Verify the expected agent ID and check mcp.update_available. Use envi_connections to match project and environment IDs. Ask about ambiguous targets. Stop on denied access.",
  "On revision 6 or later use envi_workflows for one connected environment. Prefer envi_proxy for approved HTTP destinations. Use envi_mint only with explicit consent for the narrowest GitHub repository permissions or AWS actions and resources. Never print returned credentials. Request missing policies with envi_capability. An acknowledgement does not grant permissions. With permission, envi_deploy requests a Vercel redeploy. Check envi_requests before retrying. An approved request indicates queueing only.",
  "Reuse environments. Use envi_environment only with permission. For production you need both the project connection’s production permission and explicit user authorization. Ask before deploying.",
  "Use envi_expected to list previously declared names. If none were declared, inspect the app configuration to find requirements. Requests, values, and readiness are scoped to the environment ID. If dev and prod need the same key, use separate envi_placeholders calls with their respective IDs. Never copy a value between environments unless specifically requested and authorized. For each key provide name, description (purpose, up to 240 characters) and how_to_get (accurate plain-text steps, up to 480 characters). Set optional:true only when the app works without it. Never include credentials in these fields.",
  "Group required and optional names by project and environment. Tell the owner to open Dashboard → Secrets and select the matching environment to find each set of requests. Saving a value in one environment leaves the other requests unchanged. Continue development while waiting.",
  "Keep this session open. Check envi_readiness before running a task. All required keys must be runnable, not just filled. Ask for approval in Secrets when needed. Skip unavailable optional keys. A new session needs fresh approvals. Do not replace another session's requests without permission.",
  "Use envi_task with list or preview to check project task access and session approval before starting. Readiness covers declared secrets and does not test infrastructure or service health. Start only authorized tasks. Starting fingerprints the command and working tree; a new task, changed code, a new secret, or a production run waits for a person to answer the approval card in Dashboard → Secrets, so tell the owner to answer it instead of retrying. Check status before retrying. Never retry an uncertain write or deployment automatically.",
  "API keys are proxied by default: in an approved task, known-provider keys arrive as placeholders and HTTP(S)_PROXY routes calls through Envi, which attaches the secret server-side. envi_proxy does the same explicitly. You receive only the response, never the value. A request outside the proxy policy files an approval card in Dashboard → Secrets; tell the owner to answer it instead of retrying in a loop.",
  "Prefer envi_mint over long-lived keys where a mint policy exists: you receive a short-lived scoped credential (GitHub App token or AWS session) that expires within an hour. Scope outside policy files an approval card in Dashboard → Secrets; tell the owner to answer it instead of retrying in a loop.",
  "Dashboard map for telling the human where to click: fill values and answer approval cards in Dashboard → Secrets (select project and environment); create, suspend, rotate and permission agents in Dashboard → Agents; proxy policies in Secrets → Secret proxy; mint policies in Secrets → Minted credentials; integrations in Dashboard → Integrations; billing in Settings → Billing. Full guide: docs/AGENT-GUIDE.md in the Envi repo.",
  "Named grants are separate from project connections. Use envi_discover for grant IDs and permissions. envi_use requires a grant with use permission. For missing access, call envi_request once without values and check envi_requests for approval. Only perform explicitly requested changes. Never expose secret values or switch to a human login. Use envi_read only for an explicit raw-value request with read permission and informed consent.",
].join("\n");

export function agentInstructions(revision: unknown) {
  const current = typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 0 ? revision : 0;
  const outdated = current < latestRevision;
  return {
    revision: current,
    latest_revision: latestRevision,
    update_available: outdated,
    instructions: outdated
      ? "Tell the user that this Envi MCP binary is outdated. Update the CLI or rebuild local envii with make dev-cli, then restart the MCP connection. Do not assume newer tools are available.\n" + instructions
      : instructions,
  };
}
