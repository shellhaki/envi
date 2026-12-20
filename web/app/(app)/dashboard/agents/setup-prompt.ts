// Only public identifiers belong in the prompt. Never interpolate the credential
// or user-authored names and descriptions into instructions for another agent.
export function setupPrompt(host: string, agentId: string) {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");
  const cloud = host === "cloud.envisecrets.com" || host === "envisecrets.com";
  const command = local ? "envii mcp" : "envi mcp";
  const target = local
    ? "Set ENVI_API_URL=http://127.0.0.1:8080. Use the local envii binary in ~/.local/bin. Never fall back to Envi Cloud."
    : cloud
      ? "Set ENVI_API_URL=https://api.envisecrets.com."
      : "Ask me for the public HTTPS API URL of this Envi instance and set ENVI_API_URL to that URL before connecting.";

  return `Connect this project to Envi using MCP. Configure your MCP client to launch \`${command}\` over stdio from the project directory. ${target}

Use ENVI_AGENT_KEY from the client's secure environment. If it is missing, pause and ask me to add it through the client's secret settings. Never ask me to paste it into chat, print it, write it to a file, or use my personal login.

Call envi_whoami and verify that agent.id is ${agentId}. Stop if it differs. Follow mcp.instructions and tell me if mcp.update_available is true. Call envi_connections and report the available projects and environments. Ask before changing production or deploying.`;
}
