// Envelope encryption building blocks: HKDF keys, AES-256-GCM boxes and sealed boxes (X-Wing or X25519).
// AES-GCM and X-Wing come from @envilabs/crypto. What is here is Envi's own: key pairs that also open older
// X25519 boxes, and X25519 itself.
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

import * as shared from "@envilabs/crypto";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

const text = new TextEncoder();
const XWING_PUBLIC_BYTES = 1216;
const PRIVATE_BYTES = 64;
// Starts every X-Wing box. An X25519 box starts with 32 random bytes, so the two can't be mixed up.
const XWING_HEADER = text.encode("envi-xw1");

export function concat(...parts: Uint8Array[]): Uint8Array {
  const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

export const randomBytes = (byteCount: number) => crypto.getRandomValues(new Uint8Array(byteCount));

// deriveKey turns a secret (a token, a recovery key) into a 32-byte key for one purpose.
export function deriveKey(secret: Uint8Array | string, purpose: string): Uint8Array {
  return hkdf(sha256, typeof secret === "string" ? text.encode(secret) : secret, undefined, text.encode(purpose), 32);
}

export const wrap: typeof shared.encrypt = shared.encrypt;

// unwrap throws when the key is wrong, the box was changed, or `bound` differs from when it was made.
export const unwrap: typeof shared.decrypt = shared.decrypt;

export function newKeyPair(postQuantum = false) {
  const privateKey = postQuantum ? randomBytes(PRIVATE_BYTES) : x25519.utils.randomSecretKey();
  return { privateKey, publicKey: publicKeyOf(privateKey) };
}

export const isPostQuantumKey = (publicKey: Uint8Array) => publicKey.length === XWING_PUBLIC_BYTES;
export const isPostQuantumBox = (box: Uint8Array) => XWING_HEADER.every((byte, i) => box[i] === byte);

const isPostQuantumPrivateKey = (privateKey: Uint8Array) => privateKey.length === PRIVATE_BYTES;
const xwingSeed = (privateKey: Uint8Array) => privateKey.subarray(0, 32);
const x25519Part = (privateKey: Uint8Array) => (isPostQuantumPrivateKey(privateKey) ? privateKey.subarray(32) : privateKey);

export const publicKeyOf = (privateKey: Uint8Array): Uint8Array =>
  isPostQuantumPrivateKey(privateKey) ? shared.publicKeyOf(xwingSeed(privateKey)) : x25519.getPublicKey(privateKey);

function x25519BoxKey(secret: Uint8Array, ephemeral: Uint8Array, recipient: Uint8Array) {
  return hkdf(sha256, secret, concat(ephemeral, recipient), text.encode("envi/seal/v1"), 32);
}

export async function seal(publicKey: Uint8Array, plain: Uint8Array, bound: string): Promise<Uint8Array> {
  if (isPostQuantumKey(publicKey)) return shared.seal(publicKey, plain, bound);
  const recipient = new Uint8Array(publicKey);
  const ephemeral = newKeyPair();
  const secret = x25519.getSharedSecret(ephemeral.privateKey, recipient);
  return concat(ephemeral.publicKey, await wrap(x25519BoxKey(secret, ephemeral.publicKey, recipient), plain, bound));
}

export async function open(privateKey: Uint8Array, box: Uint8Array, bound: string): Promise<Uint8Array> {
  const boxBytes = new Uint8Array(box);
  if (isPostQuantumBox(boxBytes)) {
    if (!isPostQuantumPrivateKey(privateKey)) throw new Error("this box needs a post-quantum key");
    return shared.open(xwingSeed(privateKey), boxBytes, bound);
  }
  const ownPrivateKey = x25519Part(privateKey);
  const ephemeral = boxBytes.subarray(0, 32);
  const secret = x25519.getSharedSecret(ownPrivateKey, ephemeral);
  return unwrap(x25519BoxKey(secret, ephemeral, publicKeyOf(ownPrivateKey)), boxBytes.subarray(32), bound);
}
