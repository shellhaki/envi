import { spawnSync } from "node:child_process";
import { compare } from "bcryptjs";
import { expect, test } from "bun:test";
import { usersFile, validate, install, source, deploy } from "./boxd";

const admin = { email: "admin@example.test", role: "admin" as const };
const password = "synthetic-test-password";

test("Boxd validates instance and users before creating a machine", async () => {
  expect(validate("my-team", password, [admin])).toBe("");
  expect(
    validate("my-team", password, [
      admin,
      { ...admin, email: admin.email.toUpperCase() },
    ]),
  ).not.toBe("");
  expect(validate("demo", "a".repeat(73), [admin])).not.toBe("");
  expect(
    validate("demo", password, [{ ...admin, role: "contributor" }]),
  ).not.toBe("");
  await expect(
    deploy(
      {} as Parameters<typeof deploy>[0],
      "org",
      "bad;name",
      [admin],
      password,
      () => {},
    ),
  ).rejects.toThrow("lowercase");
});

test("uploaded accounts use hashes and preserve role boundaries", async () => {
  const file = await usersFile([
    { ...admin, password },
    {
      email: "qa@example.test",
      role: "contributor",
      password: "another-test-password",
    },
  ]);
  expect(file).not.toContain("test-password");
  const records = Array.from(file.matchAll(/role = "(\w+)"\nhash = "([^"]+)"/g), ([,role,hash])=>({role,hash}));
  expect(records.map((r) => r.role)).toEqual(["admin", "contributor"]);
  expect(await compare(password, records[0].hash)).toBe(true);
  expect(await compare(password, records[1].hash)).toBe(false);
});

test("bootstrap is valid bash, uses pinned source and checks public endpoints", () => {
  expect(
    spawnSync("bash", ["-n"], { input: install }).status,
  ).toBe(0);
  expect(source).toMatch(/^[0-9a-f]{40}$/);
  expect(install).toContain("https://$1/auth");
  expect(install).toContain("https://$2/health");
});
