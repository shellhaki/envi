// Password keys: Argon2id over the password, then the auth key (sent to sign in) and the KEK (kept on the
// device). The same steps as the CLI's password.go; both are checked against the same test vector.

import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

export type Kdf = { memory: number; passes: number; parallelism: number };

// The weakest settings accepted from a server, so a malicious one can't make passwords cheap to guess.
// New passwords use these too.
export const MIN: Kdf = { memory: 65536, passes: 3, parallelism: 1 };

const text = new TextEncoder();

export async function derivePasswordKeys(password: string, salt: Uint8Array, kdf: Kdf) {
  if (kdf.memory < MIN.memory || kdf.passes < MIN.passes || kdf.parallelism < MIN.parallelism) {
    throw new Error("The server asked for weaker password settings than Envi allows.");
  }
  if (salt.length !== 16) throw new Error("The server sent a salt of the wrong length.");
  const master = await argon2idAsync(text.encode(password.normalize("NFC")), salt, {
    m: kdf.memory, t: kdf.passes, p: kdf.parallelism, dkLen: 32,
  });
  return {
    authKey: hkdf(sha256, master, undefined, text.encode("envi/auth/v1"), 32),
    kek: hkdf(sha256, master, undefined, text.encode("envi/kek/v1"), 32),
  };
}

export const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function fromBase64Url(value: string): Uint8Array {
  const b = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

// newPassword makes a fresh salt, derives the keys and returns the fields the API takes for a new password.
// The password itself stays here.
export async function newPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keys = await derivePasswordKeys(password, salt, MIN);
  return {
    salt: toBase64Url(salt), kdf_memory: MIN.memory, kdf_passes: MIN.passes, kdf_parallelism: MIN.parallelism,
    auth_key: toBase64Url(keys.authKey), kek: toBase64Url(keys.kek),
  };
}

// Passwords protect keys now, so short ones are refused before any work is done.
export const MIN_PASSWORD_LENGTH = 10;

// postJson posts to one of the web app's routes and throws the API's message on failure.
export async function postJson<T = Record<string, unknown>>(path: string, body: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach Envi. Check your connection and try again.");
  }
  const reply = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(reply.error || "Request failed"), { code: reply.code as string | undefined });
  return reply as T;
}
