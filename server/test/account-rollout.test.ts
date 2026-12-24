import { expect, test } from "bun:test";
import { call, newUser, testDeps } from "./helpers";

test("a session still opens before migration 053, with notifications on", async () => {
  const deps = await testDeps();
  const { token } = await newUser(deps);
  await deps.db.exec("ALTER TABLE users RENAME COLUMN email_notifications TO pending_preference");
  try {
    const reply = await call(deps, "/me", { token });
    expect(reply.status).toBe(200);
    expect(reply.json.EmailNotifications).toBe(true);
  } finally {
    await deps.db.exec("ALTER TABLE users RENAME COLUMN pending_preference TO email_notifications");
  }
});
