// Client-driven key sharing: the server lists who lacks a DEK envelope and stores the boxes a
// member's client seals for them. The server never opens the boxes it stores here.

import { Conflict, DekRequired, Forbidden, Invalid } from "../errors";
import { fail, forbidden, param, whoOf, type Ctx } from "../http";
import { allow } from "../services/access";
import * as keys from "../services/keys";

const isServiceToken = (c: Ctx) => Boolean(c.get("serviceId"));

const envScope = (envId: string) => ({ kind: "environment" as const, id: envId });

// GET /environments/:id/key-recipients lists readers who have a key pair but no DEK envelope for the
// current version, so a client holding the data key can seal them one. Person-only.
export async function keyRecipients(c: Ctx) {
  if (isServiceToken(c)) return forbidden(c);
  const { db } = c.env.deps;
  const envId = param(c, "id");
  try {
    await allow(db, c.get("userId"), envId, "read");
    const { version, missing } = await keys.missingEnvelopes(db, envScope(envId));
    return c.json({
      version,
      missing: missing.map((m) => ({ user_id: m.userId, public_key: Buffer.from(m.publicKey).toString("base64") })),
    });
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    if (err instanceof DekRequired) return fail(c, 409, "dek_required", err.message);
    return fail(c, 500, "internal", "recipients unavailable");
  }
}

type EnvelopeIn = { user_id: unknown; sealed: unknown };

// Biggest box the server will file: an X25519 ephemeral key plus a wrapped 32-byte data key, with
// room to spare for other seal shapes. Anything larger is a client bug or a junk drawer, not an envelope.
const MAX_ENVELOPE_BYTES = 256;

// POST /environments/:id/key-envelopes {version, envelopes: [{user_id, sealed}]} stores client-sealed DEK
// envelopes for readers. Boxes for people without access are skipped, never stored. Person-only.
export async function keyEnvelopes(c: Ctx) {
  if (isServiceToken(c)) return forbidden(c);
  const { db } = c.env.deps;
  const envId = param(c, "id");
  let body: { version?: unknown; envelopes?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 400, "invalid_request", "version and envelopes required");
  }
  if (typeof body?.version !== "number" || !Number.isInteger(body.version) || !Array.isArray(body.envelopes)) {
    return fail(c, 400, "invalid_request", "version and envelopes required");
  }
  if (body.envelopes.length > 1000) return fail(c, 400, "invalid_request", "at most 1000 envelopes per request");
  const boxes: { userId: string; sealed: Uint8Array }[] = [];
  for (const entry of body.envelopes as EnvelopeIn[]) {
    if (typeof entry?.user_id !== "string" || typeof entry?.sealed !== "string") {
      return fail(c, 400, "invalid_request", "each envelope needs a user_id and a sealed box");
    }
    const text = entry.sealed.replace(/\s/g, "");
    const raw = Buffer.from(text, "base64");
    if (raw.toString("base64") !== text) return fail(c, 400, "invalid_request", `the box for ${entry.user_id} is not valid base64`);
    // A sealed DEK is an ephemeral public key plus a wrapped 32-byte key: anything shorter is misshapen.
    if (raw.length < 32 + 12 + 16) return fail(c, 400, "invalid_request", `the box for ${entry.user_id} is too short to be a sealed key`);
    if (raw.length > MAX_ENVELOPE_BYTES) return fail(c, 400, "invalid_request", `the box for ${entry.user_id} is larger than a sealed key`);
    boxes.push({ userId: entry.user_id, sealed: new Uint8Array(raw) });
  }
  try {
    await allow(db, c.get("userId"), envId, "read");
    return c.json(await keys.storeEnvelopes(db, c.get("userId"), envScope(envId), body.version, boxes));
  } catch (err) {
    if (err instanceof Forbidden) return forbidden(c);
    if (err instanceof Invalid) return fail(c, 400, "invalid_request", err.message);
    if (err instanceof Conflict) return fail(c, 409, "stale_key", err.message);
    if (err instanceof DekRequired) return fail(c, 409, "dek_required", err.message);
    return fail(c, 500, "internal", "envelopes unavailable");
  }
}
