// Bump only when the CLI's tools or input fields change. Copy changes ship
// immediately on reconnect. Never interpolate account or project data here.
const latestRevision = 10;

const instructions = [
  "Simple workflow: request secrets with envi_placeholders; the owner is told by email and the bell in the dashboard. To use secrets, call envi_task start with command (exact argv) and description (plain English, what it does). The owner approves once or always allows this command from the bell. Changed code or production asks again.",
  "Start with envi_whoami. Verify the expected agent ID and check mcp.update_available. Use envi_connections to match project and environment IDs. Ask about ambiguous targets. Stop on denied access.",
  "Reuse environments. Use envi_environment only with permission. For production you need both the project connection’s production permission and explicit user authorization. Ask before deploying.",
  "Use envi_expected to list previously declared names. If none were declared, inspect the app configuration to find requirements. Requests, values, and readiness are scoped to the environment ID. If dev and prod need the same key, use separate envi_placeholders calls with their respective IDs. Never copy a value between environments unless specifically requested and authorized. For each key provide name, description (purpose, up to 240 characters) and how_to_get (accurate plain-text steps, up to 480 characters). Set optional:true only when the app works without it. Never include credentials in these fields.",
  "Group required and optional names by project and environment. Saving a value in one environment leaves the other requests unchanged. Continue development while waiting.",
  "Use one MCP session for all your work and keep it open. Never open a short session to try something: closing it stops its commands, and each new session makes the owner unlock the secrets again. Check envi_readiness before running a task. Required keys must be filled; approving the command seals them for this session. Skip unavailable optional keys. After a restart, an always-allowed command asks the owner to unlock its secrets again. Do not replace another session's requests without permission.",
  "Use envi_task with list or preview to check project task access and session approval before starting. Readiness covers declared secrets and does not test infrastructure or service health. Start only authorized tasks. Starting fingerprints the command and working tree; a new task, changed code, a new secret, or a production run waits for a person to answer from the bell in the dashboard, so tell the owner to answer it instead of retrying. Start answers with the result: completed, failed with an exit_code, or running. Output is never returned, because it could contain secrets, so do not wait for it, and do not start a command again to see it. Check envi_task status with the same command before retrying. Never retry an uncertain write or deployment automatically.",
  "You cannot read, write or rotate a secret value directly. Ask for a value with envi_placeholders and use it through envi_task. If a project or permission is missing, call envi_request once without values and check envi_requests. Only perform explicitly requested changes. Never expose secret values or switch to a human login.",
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
