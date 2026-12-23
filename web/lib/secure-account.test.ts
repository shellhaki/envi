import { describe, expect, test } from "bun:test";
import { needsSecuring } from "./secure-account";

const cloud = { mode: "cloud", sign_in: "email" as const, passwords: true, billing: true };
const done = { PasswordSet: true, DefaultPassword: false, TwoFactor: true, KeyInSession: true };

describe("needsSecuring", () => {
  test("someone with their own password and two-step sign-in goes straight to the dashboard", () => {
    expect(needsSecuring(done, cloud)).toBe(false);
  });
  test("a temporary password, or none at all, must be replaced first", () => {
    expect(needsSecuring({ ...done, DefaultPassword: true }, cloud)).toBe(true);
    expect(needsSecuring({ ...done, PasswordSet: false, TwoFactor: false, KeyInSession: false }, cloud)).toBe(true);
  });
  test("two-step sign-in is asked for when the session can set it up", () => {
    expect(needsSecuring({ ...done, TwoFactor: false }, cloud)).toBe(true);
    expect(needsSecuring({ ...done, TwoFactor: false, KeyInSession: false }, cloud)).toBe(false);
  });
  test("with Envi Auth, only the recovery key and two-step sign-in are asked for", () => {
    const auth = { ...cloud, auth: "https://auth.envisecrets.com" };
    const person = { PasswordSet: false, DefaultPassword: false, TwoFactor: true, KeyInSession: true, HasRecoveryKey: true };
    expect(needsSecuring(person, auth)).toBe(false);
    expect(needsSecuring({ ...person, HasRecoveryKey: false }, auth)).toBe(true);
    expect(needsSecuring({ ...person, TwoFactor: false }, auth)).toBe(true);
    expect(needsSecuring({ ...person, TwoFactor: false, HasRecoveryKey: false, KeyInSession: false }, auth)).toBe(false);
  });
  test("self-hosted instances and servers without passwords are left alone", () => {
    const bare = { PasswordSet: false, DefaultPassword: false, TwoFactor: false, KeyInSession: false };
    expect(needsSecuring(bare, { ...cloud, sign_in: "password" })).toBe(false);
    expect(needsSecuring(bare, { ...cloud, passwords: false })).toBe(false);
  });
});
