import { isLocalUrl, type Config } from "./config";
import { makeCipher } from "./crypto";
import type { Db } from "./db";
import type { Deps, Live } from "./deps";
import { noMailer, resendMailer } from "./mail";
import type { Redis } from "./redis";
import { paystackClient, type Paystack } from "./services/paystack";
import type { Users } from "./services/instance";

// makeDeps assembles everything a request needs from the config and the runtime's db and redis.
export async function makeDeps(
  config: Config, db: Db, redis: Redis, background: (work: Promise<unknown>) => void, users: Users | null = null,
  live: Live | null = null,
): Promise<Deps> {
  return {
    config,
    db,
    redis,
    cipher: await makeCipher(config.encryptionKey),
    // A self-hosted instance with a users file needs no email provider.
    mailer: config.resendApiKey ? resendMailer(config.resendApiKey, config.resendFrom) : noMailer,
    paystack: billingProvider(config),
    users,
    live,
    background,
    now: () => new Date(),
  };
}

// billingProvider returns the Paystack client when this deployment bills, or null.
export function billingProvider(config: Config): Paystack | null {
  if (config.mode !== "hosted") return null;
  let client: Paystack;
  try {
    client = paystackClient(config.paystack.secretKey);
  } catch (err) {
    console.warn(`WARNING: billing is OFF: ${(err as Error).message} (hosted mode needs PAYSTACK_SECRET_KEY)`);
    return null;
  }
  // A live key with a local database or dashboard is a laptop, whatever ENVIRONMENT says.
  if (client.live && (!config.environment || isLocalUrl(config.databaseUrl) || isLocalUrl(config.webUrl))) {
    throw new Error("refusing to start: a live Paystack key (sk_live_) on a local instance");
  }
  if (!config.paystack.webhookSecret) console.warn("WARNING: PAYSTACK_WEBHOOK_SECRET is unset — payments will be taken but never recorded");
  return client;
}
