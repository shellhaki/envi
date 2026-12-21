import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("a session still opens before migration 040 without assuming task consent", async () => {
  const deps = await testDeps();
  const { token } = await newUser(deps);
  await deps.db.exec("ALTER TABLE users RENAME COLUMN auto_approve_agent_tasks TO pending_preference");
  try {
    const reply = await call(deps, "/me", { token });
    expect(reply.status).toBe(200);
    expect(reply.json.AutoApproveAgentTasks).toBe(false);
  } finally {
    await deps.db.exec("ALTER TABLE users RENAME COLUMN pending_preference TO auto_approve_agent_tasks");
  }
  expect((await call(deps, "/me", { token })).json.AutoApproveAgentTasks).toBe(true);
});
