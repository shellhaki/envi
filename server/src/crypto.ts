// Secrets are AES-256-GCM, stored as nonce + ciphertext + tag: the same bytes the retired Go server wrote, so data it stored still reads.

const NONCE_BYTES = 12;

// A Cipher encrypts values. The server key's cipher ignores `bound`; a data key's cipher binds each value
// to where it belongs (environment and name), so a box copied to another row fails to open.
export type Cipher = {
  seal(plain: string, bound?: string): Promise<Buffer>;
  open(sealed: Uint8Array, bound?: string): Promise<string>;
};

export async function makeCipher(key: string): Promise<Cipher> {
  if (key === "") return retiredCipher;
  const raw = new TextEncoder().encode(key);
  if (raw.length !== 32) throw new Error("encryption key must be 32 bytes");
  return aesCipher(raw, false);
}

// aesCipher is AES-256-GCM with a 32-byte key. With binding on, `bound` is the additional data.
export async function aesCipher(raw: Uint8Array, binding: boolean): Promise<Cipher> {
  const aesKey = await crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
  const extra = (bound = "") => (binding ? { additionalData: new TextEncoder().encode(bound) } : {});
  return {
    async seal(plain, bound) {
      const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
      const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, ...extra(bound) }, aesKey, new TextEncoder().encode(plain));
      return Buffer.concat([nonce, new Uint8Array(sealed)]);
    },
    async open(stored, bound) {
      const sealed = new Uint8Array(stored);
      if (sealed.length < NONCE_BYTES) throw new Error("invalid ciphertext");
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: sealed.subarray(0, NONCE_BYTES), ...extra(bound) },
        aesKey,
        sealed.subarray(NONCE_BYTES),
      );
      return new TextDecoder().decode(plain);
    },
  };
}

// After cutover (ENVI_MASTER_KEY=retired) there is no server key; anything still needing it fails loudly.
const retiredCipher: Cipher = {
  seal: () => Promise.reject(new Error("the server key is retired")),
  open: () => Promise.reject(new Error("the server key is retired")),
};

export function randomToken(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

// hashToken is what is stored instead of a token, so a database leak reveals no usable tokens.
export async function hashToken(token: string): Promise<Buffer> {
  return Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

export async function sha256Hex(value: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function hmacHex(hash: string, secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash }, false, ["sign"]);
  return toHex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))));
}

export const hmacSha256Hex = (secret: string, message: string) => hmacHex("SHA-256", secret, message);
export const hmacSha512Hex = (secret: string, message: string) => hmacHex("SHA-512", secret, message);

// equalHex compares in constant time, so it leaks nothing about how much matched.
export function equalHex(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// randomBelow returns a uniform random integer in [0, bound).
export function randomBelow(bound: number): number {
  const limit = Math.floor(0x1_0000_0000 / bound) * bound;
  for (;;) {
    const value = crypto.getRandomValues(new Uint32Array(1))[0];
    if (value < limit) return value % bound;
  }
}
