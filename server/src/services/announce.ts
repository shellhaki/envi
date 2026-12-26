// Sending an operator's announcement to every subscribed user.

import type { Deps } from "../deps";
import { Invalid } from "../errors";
import { announcementEmail } from "../emails/announcement";
import * as admin from "./admin";

export const MAX_SUBJECT_LENGTH = 120;
// Matches the web form's maxLength (web/app/(app)/admin/announce.tsx). Bodies
// are mass-mailed as HTML email, so the cap is a real size, not a formality.
export const MAX_BODY_LENGTH = 20_000;
const MAX_IDEMPOTENCY_KEY_LENGTH = 512;

const announcementColumns = "id, subject, body, sent_by_email, recipients, failures, created_at";

// Delivery state without a schema change: a claim is inserted with
// failures = recipients + 1 (see admin.recordAnnouncement) and
// admin.noteFailures overwrites it with the real failure count once
// sendMany finishes, so failures > recipients means "not yet delivered".
// Legacy rows all have failures <= recipients and read as delivered.
// `delivering` tracks ids this process is already sending to, so a replay
// arriving while the first attempt is in flight does not email twice;
// RESUME_AFTER_MS keeps a replay in another process from resuming a send
// that may still be running there.
const delivering = new Set<string>();
const RESUME_AFTER_MS = 5 * 60 * 1000;
const SNAPSHOT_TTL_SECONDS = 7 * 24 * 60 * 60;

type AnnouncementRecord = { id: string; subject: string; body: string; recipients: number; failures: number; created_at?: string };

const isPending = (record: { failures: number; recipients: number }) => record.failures > record.recipients;

function publicRecord<T extends { failures: number; recipients: number }>(record: T): T {
  return isPending(record) ? ({ ...record, failures: 0 } as T) : record;
}

function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

// The recipient list is snapshotted in Redis (best effort) so a resumed
// delivery goes to the original list, not whoever subscribed in between.
// Without a snapshot the current recipients are used.
async function saveSnapshot(deps: Deps, id: string, recipients: string[]) {
  try {
    await deps.redis.set(`announcement:${id}:recipients`, JSON.stringify(recipients), SNAPSHOT_TTL_SECONDS);
  } catch { /* best effort: resume falls back to the current recipients */ }
}

async function loadSnapshot(deps: Deps, id: string): Promise<string[] | undefined> {
  try {
    const raw = await deps.redis.get(`announcement:${id}:recipients`);
    if (!raw) return undefined;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.every((entry) => typeof entry === "string") ? (parsed as string[]) : undefined;
  } catch {
    return undefined;
  }
}

async function dropSnapshot(deps: Deps, id: string) {
  try {
    await deps.redis.del(`announcement:${id}:recipients`);
  } catch { /* best effort */ }
}

async function deliver(deps: Deps, record: AnnouncementRecord, recipients: string[]) {
  delivering.add(record.id);
  try {
    await saveSnapshot(deps, record.id, recipients);
    const messages = recipients.map((email) => announcementEmail(email, record.subject, record.body, deps.config.webUrl));
    let failed: number;
    try {
      failed = await deps.mailer.sendMany(messages);
    } catch (err) {
      console.error(`announcement ${record.id} delivery failed: ${errorText(err)}`);
      failed = recipients.length;
    }
    try {
      await admin.noteFailures(deps.db, record.id, failed, recipients.length);
      await dropSnapshot(deps, record.id);
    } catch (err) {
      // Leave the pending marker in place so a replay with the same key resumes delivery.
      console.error(`announcement ${record.id} could not be marked delivered: ${errorText(err)}`);
      return;
    }
    console.log(`announcement ${record.id} sent to ${recipients.length} recipients, ${failed} failed`);
  } catch (err) {
    console.error(`announcement ${record.id} delivery failed: ${errorText(err)}`);
  } finally {
    delivering.delete(record.id);
  }
}

// announcementIdForKey derives the announcement's primary key from its
// idempotency key. The key is a random UUID minted by the client for one
// pending confirmation; hashing it into the PK means the existing primary-key
// uniqueness is the durable claim — no listing can show the announcement
// twice, and a retried POST conflicts on that key instead of emailing twice.
async function announcementIdForKey(key: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`announcement:${key}`)),
  );
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// claimAnnouncement inserts the announcement only if its id is not taken.
// { record, claimed: false } means the id (and therefore the idempotency key)
// was already claimed: callers return that prior record, resuming its
// delivery only if it is still pending and no attempt is in flight.
async function claimAnnouncement(
  deps: Deps, id: string, actorId: string, actorEmail: string,
  subject: string, body: string, recipients: number,
) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const inserted = await deps.db.one(
      `INSERT INTO announcements (id, subject, body, sent_by, sent_by_email, recipients, failures)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING RETURNING ${announcementColumns}`,
      [id, subject, body, actorId || null, actorEmail, recipients, recipients + 1],
    );
    if (inserted) {
      // Mark in-flight synchronously so a concurrent replay cannot also send.
      delivering.add(id);
      return { record: inserted, claimed: true };
    }
    const prior = await deps.db.one(
      `SELECT ${announcementColumns} FROM announcements WHERE id = $1`, [id],
    );
    if (prior) return { record: prior, claimed: false };
    // The conflicting insert rolled back; claim it ourselves on the retry.
  }
  throw new Error("announcement claim failed");
}

// sendAnnouncement records the announcement, then emails every subscribed user in the background.
// When idempotencyKey is given, a repeat of the same key returns the original
// record without recording or emailing again.
export async function sendAnnouncement(
  deps: Deps, actorId: string, actorEmail: string, subject: string, body: string,
  idempotencyKey?: string,
) {
  const cleanSubject = subject.trim();
  if (!cleanSubject) throw new Invalid("subject is required");
  if (cleanSubject.length > MAX_SUBJECT_LENGTH) {
    throw new Invalid(`subject must be at most ${MAX_SUBJECT_LENGTH} characters`);
  }
  const cleanBody = body.trim();
  if (!cleanBody) throw new Invalid("body is required");
  if (cleanBody.length > MAX_BODY_LENGTH) {
    throw new Invalid(`body must be at most ${MAX_BODY_LENGTH} characters`);
  }
  const key = (idempotencyKey ?? "").trim();
  if (key.length > MAX_IDEMPOTENCY_KEY_LENGTH) throw new Invalid("idempotency_key is too long");

  const recipients = await admin.recipients(deps.db);
  if (!key) {
    const record = await admin.recordAnnouncement(deps.db, actorId, actorEmail, cleanSubject, cleanBody, recipients.length);
    deps.background(deliver(deps, record! as AnnouncementRecord, recipients));
    return record;
  }
  const claim = await claimAnnouncement(
    deps, await announcementIdForKey(key), actorId, actorEmail, cleanSubject, cleanBody, recipients.length,
  );
  if (!claim.claimed) {
    const prior = claim.record as AnnouncementRecord;
    if (isPending(prior) && !delivering.has(prior.id)) {
      const created = new Date(prior.created_at ?? "").getTime();
      if (Number.isNaN(created) || Date.now() - created > RESUME_AFTER_MS) {
        // An earlier attempt died before recording its failures (crash,
        // restart, deploy): resume it instead of returning it as delivered.
        delivering.add(prior.id);
        try {
          const targets = (await loadSnapshot(deps, prior.id)) ?? (await admin.recipients(deps.db));
          deps.background(deliver(deps, prior, targets));
        } catch (err) {
          delivering.delete(prior.id);
          console.error(`announcement ${prior.id} could not be resumed: ${errorText(err)}`);
        }
      }
    }
    return publicRecord(prior);
  }
  deps.background(deliver(deps, claim.record as AnnouncementRecord, recipients));
  return publicRecord(claim.record as AnnouncementRecord);
}
