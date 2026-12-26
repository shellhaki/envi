// The users file of a self-hosted instance: who may sign in, their role, and a hash of their password.
// A password written in plain text (to reset it) is hashed and the file rewritten the next time it is read.

import { chmod, rename, unlink, writeFile } from "node:fs/promises";
import { randomBelow } from "../crypto";
import { Invalid } from "../errors";

export type Role = "admin" | "contributor";
export type FileUser = { email: string; role: Role; hash: string };

export interface Users {
  list(): Promise<FileUser[]>;
  find(email: string): Promise<FileUser | undefined>;
  verify(email: string, password: string): Promise<FileUser | undefined>;
  // add and resetPassword return the new password; it is shown once and never stored.
  add(email: string): Promise<string>;
  resetPassword(email: string): Promise<string>;
  setPassword(email: string, password: string): Promise<void>;
  remove(email: string): Promise<void>;
}

const HEADER = `# The people who can sign in to this Envi instance.
#
# Forgot a password? Replace that person's hash line with
#   password = "a new password"
# then sign in with it. Envi hashes it and rewrites the line.
`;

export const MIN_PASSWORD_LENGTH = 10;

// DUMMY_BCRYPT_HASH is a valid bcrypt hash of a discarded throwaway password. verify() checks
// against it for unknown addresses so a missing user costs the same work as a wrong password.
const DUMMY_BCRYPT_HASH = "$2b$10$ynboEsoOVQCq3cdSfe0gsusb/YebrrHkzyP9DbeUYY7PIUBZXGWBm";

type Entry = { email?: unknown; role?: unknown; hash?: unknown; password?: unknown };

// usersFile keeps the users in a TOML file at path. Bun only: the hosted Worker signs in by email instead.
export function usersFile(path: string): Users {
  // Every load-modify-save runs inside this one queue, so concurrent writes
  // cannot overwrite each other with stale snapshots. The chain settles to
  // undefined either way, so one failed write does not poison later ones.
  let writing: Promise<unknown> = Promise.resolve();
  let tmpCounter = 0;

  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = writing.then(run, run);
    writing = result.then(() => undefined, () => undefined);
    return result;
  }

  async function loadUnlocked(): Promise<{ users: FileUser[]; changed: boolean }> {
    const file = Bun.file(path);
    if (!(await file.exists())) throw new Error(`the users file ${path} does not exist`);
    const parsed = Bun.TOML.parse(await file.text()) as { user?: Entry[] };
    const users: FileUser[] = [];
    const seen = new Set<string>();
    let changed = false;
    for (const entry of parsed.user ?? []) {
      const email = normalise(String(entry.email ?? ""));
      if (!email) continue;
      // The file is hand-edited: a duplicate address would leave the later
      // entry unreachable, so refuse it loudly instead of guessing.
      if (seen.has(email)) {
        throw new Error(`the users file ${path} lists ${email} more than once; remove the duplicate [[user]] entry`);
      }
      seen.add(email);
      const role: Role = entry.role === "admin" ? "admin" : "contributor";
      let hash = typeof entry.hash === "string" ? entry.hash : "";
      if (typeof entry.password === "string" && entry.password) {
        hash = await Bun.password.hash(entry.password, "bcrypt");
        changed = true;
      }
      users.push({ email, role, hash });
    }
    return { users, changed };
  }

  async function load(): Promise<FileUser[]> {
    return enqueue(async () => {
      const { users, changed } = await loadUnlocked();
      if (changed) await save(users);
      return users;
    });
  }

  // save writes a temp file in the same directory and renames it over the
  // users file, so a crash mid-write cannot leave a truncated file behind.
  async function save(users: FileUser[]) {
    const body = users.map((user) => `[[user]]\nemail = ${JSON.stringify(user.email)}\nrole = ${JSON.stringify(user.role)}\nhash = ${JSON.stringify(user.hash)}\n`);
    const text = `${HEADER}\n${body.join("\n")}`;
    const tempPath = `${path}.tmp-${process.pid}-${++tmpCounter}`;
    try {
      await writeFile(tempPath, text, { mode: 0o600 });
      await chmod(tempPath, 0o600);
      await rename(tempPath, path);
    } catch (err) {
      await unlink(tempPath).catch(() => undefined);
      throw err;
    }
  }

  async function update(email: string, change: (users: FileUser[], index: number) => void) {
    return enqueue(async () => {
      const { users, changed } = await loadUnlocked();
      try {
        const index = users.findIndex((user) => user.email === normalise(email));
        change(users, index);
      } catch (err) {
        // Still persist a plaintext rehash picked up by this load, as load() would have.
        if (changed) await save(users).catch(() => undefined);
        throw err;
      }
      await save(users);
    });
  }

  return {
    list: load,
    async find(email) {
      return (await load()).find((user) => user.email === normalise(email));
    },
    async verify(email, password) {
      const user = (await load()).find((candidate) => candidate.email === normalise(email));
      if (!user?.hash) {
        // Spend the same bcrypt work as a wrong password for a known user, so
        // timing does not reveal which addresses belong to this instance.
        await Bun.password.verify(password || "timing-dummy", DUMMY_BCRYPT_HASH).catch(() => false);
        return undefined;
      }
      return (await Bun.password.verify(password, user.hash).catch(() => false)) ? user : undefined;
    },
    async add(email) {
      const normalisedEmail = normalise(email);
      if (!/^[^\s@]+@[^\s@]+$/.test(normalisedEmail)) throw new Invalid("a valid email address is required");
      const password = generatePassword();
      const hash = await Bun.password.hash(password, "bcrypt");
      await update(normalisedEmail, (users, index) => {
        if (index !== -1) throw new Invalid(`${normalisedEmail} can already sign in`);
        users.push({ email: normalisedEmail, role: "contributor", hash });
      });
      return password;
    },
    async resetPassword(email) {
      const password = generatePassword();
      await this.setPassword(email, password);
      return password;
    },
    async setPassword(email, password) {
      if (password.length < MIN_PASSWORD_LENGTH) throw new Invalid(`a password needs at least ${MIN_PASSWORD_LENGTH} characters`);
      const hash = await Bun.password.hash(password, "bcrypt");
      await update(email, (users, index) => {
        if (index === -1) throw new Invalid(`${normalise(email)} is not a user of this instance`);
        users[index].hash = hash;
      });
    },
    async remove(email) {
      await update(email, (users, index) => {
        if (index === -1) throw new Invalid(`${normalise(email)} is not a user of this instance`);
        if (users[index].role === "admin") throw new Invalid("the admin can't be removed");
        users.splice(index, 1);
      });
    },
  };
}

// generatePassword is 16 letters and digits in four groups, easy to read out: "k7qm-2xdp-9fwa-h3nr".
export function generatePassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  let password = "";
  for (let i = 0; i < 16; i++) {
    if (i > 0 && i % 4 === 0) password += "-";
    password += alphabet[randomBelow(alphabet.length)];
  }
  return password;
}

function normalise(email: string) {
  return email.trim().toLowerCase();
}
