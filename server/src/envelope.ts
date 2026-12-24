// Envelope encryption building blocks: HKDF keys, AES-256-GCM boxes and sealed boxes (X-Wing or X25519).
//
// wrap/unwrap: a box only the holder of a 32-byte key opens (nonce + ciphertext + tag).
// seal/open:   a box anyone with a public key can make and only the private key opens
//              (what the opener needs to reach the shared secret + a wrap under HKDF of it).
//
// There are two kinds of key pair, told apart by length:
//   post-quantum: 64-byte private key, 1216-byte public key. Boxes use X-Wing, which is X25519 and ML-KEM-768
//                 together, so both must be broken to open one. draft-connolly-cfrg-xwing-kem.
//   X25519 only:  32 bytes each. A large quantum computer could open these. Kept to read older boxes.
// A post-quantum private key is an X-Wing seed followed by an X25519 private key. The second half only opens
// boxes sealed to the same person before their key was upgraded.
// Every box takes `bound`, additional data naming what the box is for, so it can't be moved elsewhere.

import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { ml_kem768_x25519 as xwing } from "@noble/post-quantum/hybrid.js";

const text = new TextEncoder();
const NONCE_BYTES = 12;
const XWING_PUBLIC_BYTES = 1216;
const XWING_CIPHERTEXT_BYTES = 1120;
const PRIVATE_BYTES = 64;
// Starts every X-Wing box. An X25519 box starts with 32 random bytes, so the two can't be mixed up.
const XWING_HEADER = text.encode("envi-xw1");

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

export function newKeyPair(postQuantum = false) {
  const privateKey = postQuantum ? randomBytes(PRIVATE_BYTES) : x25519.utils.randomSecretKey();
  return { privateKey, publicKey: publicKeyOf(privateKey) };
}

export const isPostQuantumKey = (publicKey: Uint8Array) => publicKey.length === XWING_PUBLIC_BYTES;
export const isPostQuantumBox = (box: Uint8Array) => XWING_HEADER.every((byte, i) => box[i] === byte);

const isPair = (privateKey: Uint8Array) => privateKey.length === PRIVATE_BYTES;
const xwingSeed = (privateKey: Uint8Array) => new Uint8Array(privateKey.subarray(0, 32));
const x25519Part = (privateKey: Uint8Array) => (isPair(privateKey) ? privateKey.subarray(32) : privateKey);

export const publicKeyOf = (privateKey: Uint8Array): Uint8Array =>
  isPair(privateKey) ? xwing.keygen(xwingSeed(privateKey)).publicKey : x25519.getPublicKey(privateKey);

function sealKey(shared: Uint8Array, sent: Uint8Array, recipient: Uint8Array, purpose: string) {
  return hkdf(sha256, shared, concat(sent, recipient), text.encode(purpose), 32);
}

export async function seal(publicKey: Uint8Array, plain: Uint8Array, bound: string): Promise<Uint8Array> {
  const recipient = new Uint8Array(publicKey);
  if (isPostQuantumKey(recipient)) {
    const { cipherText, sharedSecret } = xwing.encapsulate(recipient);
    return concat(XWING_HEADER, cipherText, await wrap(sealKey(sharedSecret, cipherText, recipient, "envi/seal/v2"), plain, bound));
  }
  const ephemeral = newKeyPair();
  const shared = x25519.getSharedSecret(ephemeral.privateKey, recipient);
  return concat(ephemeral.publicKey, await wrap(sealKey(shared, ephemeral.publicKey, recipient, "envi/seal/v1"), plain, bound));
}

export async function open(privateKey: Uint8Array, box: Uint8Array, bound: string): Promise<Uint8Array> {
  const b = new Uint8Array(box);
  if (isPostQuantumBox(b)) {
    if (!isPair(privateKey)) throw new Error("this box needs a post-quantum key");
    const pair = xwing.keygen(xwingSeed(privateKey));
    const sent = b.slice(XWING_HEADER.length, XWING_HEADER.length + XWING_CIPHERTEXT_BYTES);
    const shared = xwing.decapsulate(sent, pair.secretKey);
    return unwrap(sealKey(shared, sent, pair.publicKey, "envi/seal/v2"), b.subarray(XWING_HEADER.length + XWING_CIPHERTEXT_BYTES), bound);
  }
  const own = x25519Part(privateKey);
  const ephemeral = b.subarray(0, 32);
  const shared = x25519.getSharedSecret(own, ephemeral);
  return unwrap(sealKey(shared, ephemeral, publicKeyOf(own), "envi/seal/v1"), b.subarray(32), bound);
}
