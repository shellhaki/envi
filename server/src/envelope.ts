// Envelope encryption building blocks: HKDF keys, AES-256-GCM boxes and X25519 sealed boxes.
//
// wrap/unwrap: a box only the holder of a 32-byte key opens (nonce + ciphertext + tag).
// seal/open:   a box anyone with a public key can make and only the private key opens
//              (ephemeral public key + a wrap under HKDF of the shared secret).
// Every box takes `bound`, additional data naming what the box is for, so it can't be moved elsewhere.

import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

const text = new TextEncoder();
const NONCE_BYTES = 12;

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));

// deriveKey turns a secret (a token, a recovery key) into a 32-byte key for one purpose.
export function deriveKey(secret: Uint8Array | string, purpose: string): Uint8Array {
  return hkdf(sha256, typeof secret === "string" ? text.encode(secret) : secret, undefined, text.encode(purpose), 32);
}

async function aes(key: Uint8Array, use: "encrypt" | "decrypt") {
  if (key.length !== 32) throw new Error("key must be 32 bytes");
  return crypto.subtle.importKey("raw", key as BufferSource, "AES-GCM", false, [use]);
}

export async function wrap(key: Uint8Array, plain: Uint8Array, bound: string): Promise<Uint8Array> {
  const nonce = randomBytes(NONCE_BYTES);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, additionalData: text.encode(bound) }, await aes(key, "encrypt"), plain as BufferSource,
  );
  return concat(nonce, new Uint8Array(sealed));
}

// unwrap throws when the key is wrong, the box was changed, or `bound` differs from when it was made.
export async function unwrap(key: Uint8Array, box: Uint8Array, bound: string): Promise<Uint8Array> {
  const b = new Uint8Array(box);
  if (b.length < NONCE_BYTES + 16) throw new Error("box too short");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: b.subarray(0, NONCE_BYTES), additionalData: text.encode(bound) },
    await aes(key, "decrypt"),
    b.subarray(NONCE_BYTES),
  );
  return new Uint8Array(plain);
}

export function newKeyPair() {
  const privateKey = x25519.utils.randomSecretKey();
  return { privateKey, publicKey: x25519.getPublicKey(privateKey) };
}

export const publicKeyOf = (privateKey: Uint8Array) => x25519.getPublicKey(privateKey);

function sealKey(shared: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array) {
  return hkdf(sha256, shared, concat(ephemeral, recipient), text.encode("envi/seal/v1"), 32);
}

export async function seal(publicKey: Uint8Array, plain: Uint8Array, bound: string): Promise<Uint8Array> {
  const ephemeral = newKeyPair();
  const shared = x25519.getSharedSecret(ephemeral.privateKey, publicKey);
  return concat(ephemeral.publicKey, await wrap(sealKey(shared, ephemeral.publicKey, publicKey), plain, bound));
}

export async function open(privateKey: Uint8Array, box: Uint8Array, bound: string): Promise<Uint8Array> {
  const b = new Uint8Array(box);
  const ephemeral = b.subarray(0, 32);
  const shared = x25519.getSharedSecret(privateKey, ephemeral);
  return unwrap(sealKey(shared, ephemeral, publicKeyOf(privateKey)), b.subarray(32), bound);
}
