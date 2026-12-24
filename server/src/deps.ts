import type { Config } from "./config";
import type { Cipher } from "./crypto";
import type { Db } from "./db";
import type { Mailer } from "./mail";
import type { Redis } from "./redis";
import type { Paystack } from "./services/paystack";
import type { Users } from "./services/instance";

// Live tells the apps watching a project that something in it changed. It is a Durable Object on
// Cloudflare; null where there is none (a self-hosted Bun server, tests), and apps then poll instead.
export type Live = {
  changed(projectId: string): Promise<void>;
  connect(projectId: string, request: Request): Promise<Response>;
};

// Deps is everything a request needs. Each entry file (server.ts, worker.ts) builds it.
export type Deps = {
  config: Config;
  db: Db;
  redis: Redis;
  cipher: Cipher;
  mailer: Mailer;
  paystack: Paystack | null; // null when billing is off
  users: Users | null; // the users file of a self-hosted instance, or null for email sign-in
  live: Live | null;
  // Tells the Envi admin page that an account was made, never whose. Only Envi Cloud has it.
  countAccount?: () => Promise<void>;
  // background keeps work running after the response is sent (waitUntil on Workers).
  background(work: Promise<unknown>): void;
  now(): Date;
};

export type AppEnv = {
  Bindings: { deps: Deps };
  Variables: {
    userId: string;
    userPermission: string;
    // The person's private key, when their session carries it (signed in with a password or an API key).
    userKey: Uint8Array | null;
    serviceId: string;
    // A service token's row and the key derived from the token itself, which opens its envelopes.
    tokenId: string;
    tokenKey: Uint8Array | null;
    serviceEnv: string;
    servicePermission: string;
    operatorRole: string;
    operatorEmail: string;
  };
};
