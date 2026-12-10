import { describe, expect, test } from "bun:test";
import { derivePasswordKeys, fromBase64Url, toBase64Url } from "./password";

// The same vector as cli/internal/cli/password_test.go: two separate implementations must agree.
const VECTOR = {
  password: "correct horse battery staple ñ",
  salt: new TextEncoder().encode("0123456789abcdef"),
  auth: "lOkAZq37f4FJKcGv-EVRSTSt0yRw1sNxidUcRO3HGB0",
  kek: "R7XbQRfR_N_bDM10uyR7oSVMR5XGsC5o1pJE-nKd_g8",
};

describe("password keys", () => {
  test("match the CLI's", async () => {
    const k = await derivePasswordKeys(VECTOR.password, VECTOR.salt, { memory: 65536, passes: 3, parallelism: 1 });
    expect(toBase64Url(k.authKey)).toBe(VECTOR.auth);
    expect(toBase64Url(k.kek)).toBe(VECTOR.kek);
  }, 30000);

  test("the same password typed two ways gives the same keys", async () => {
    const kdf = { memory: 65536, passes: 3, parallelism: 1 };
    const composed = await derivePasswordKeys("ñ", VECTOR.salt, kdf);
    const decomposed = await derivePasswordKeys("ñ", VECTOR.salt, kdf);
    expect(toBase64Url(composed.authKey)).toBe(toBase64Url(decomposed.authKey));
  }, 30000);

  test("weak settings from a server are refused", async () => {
    await expect(derivePasswordKeys("x", VECTOR.salt, { memory: 1024, passes: 3, parallelism: 1 })).rejects.toThrow("weaker");
    await expect(derivePasswordKeys("x", new Uint8Array(8), { memory: 65536, passes: 3, parallelism: 1 })).rejects.toThrow("salt");
  });

  test("base64url round trip", () => {
    const b = new Uint8Array([0, 251, 255, 62, 63]);
    expect(Array.from(fromBase64Url(toBase64Url(b)))).toEqual(Array.from(b));
  });
});
