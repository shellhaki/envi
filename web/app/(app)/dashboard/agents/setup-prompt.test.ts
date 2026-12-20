import { expect, test } from "bun:test";
import { setupPrompt } from "./setup-prompt";

test("local dashboards use the isolated CLI and loopback API", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "cloud.localhost"]) {
    const prompt = setupPrompt(host, "example-id");
    expect(prompt).toContain("envii mcp");
    expect(prompt).toContain("ENVI_API_URL=http://127.0.0.1:8080");
    expect(prompt).not.toContain("api.envisecrets.com");
  }
});

test("cloud setup verifies the selected agent without embedding a key", () => {
  const prompt = setupPrompt("cloud.envisecrets.com", "example-id");
  expect(prompt).toContain("envi mcp");
  expect(prompt).toContain("ENVI_API_URL=https://api.envisecrets.com");
  expect(prompt).toContain("agent.id is example-id");
  expect(prompt).not.toContain("ENVI_AGENT_KEY=");
  expect(prompt).not.toContain("127.0.0.1");
});

test("custom domains never silently default to Cloud", () => {
  expect(setupPrompt("internal.example", "id")).toContain("Ask me for the public HTTPS API URL");
});
