import type { MiddlewareHandler } from "hono";
import { isUniqueViolation } from "../db";
import type { AppEnv } from "../deps";
import { fail, isEmail, param, readBody, type Ctx } from "../http";
import * as clients from "../services/vaultClients";

export const vaultOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("userId") || c.get("userPermission")) {
    return fail(c, 403, "forbidden", "Sign in as a person to use Vault.");
  }
  c.header("Cache-Control", "no-store");
  return next();
};

export async function list(c: Ctx) {
  return c.json(await clients.listClients(c.env.deps.db, c.get("userId")));
}

export async function createClient(c: Ctx) {
  const body = await readBody(c, { name: "string", contact_name: "string", contact_email: "string" });
  if (!body) return fail(c, 400, "invalid_request", "Enter valid client details.");
  const name = body.name.trim();
  const contact_name = body.contact_name.trim();
  const contact_email = body.contact_email.trim().toLowerCase();
  if (!name || name.length > 120 || contact_name.length > 120) {
    return fail(c, 400, "invalid_request", "Enter a client name of up to 120 characters. Contact names have the same limit.");
  }
  if (contact_email && (contact_email.length > 254 || !isEmail(contact_email))) {
    return fail(c, 400, "invalid_request", "Enter a valid contact email.");
  }
  const client = await clients.addClient(c.env.deps.db, c.get("userId"), { name, contact_name, contact_email });
  return c.json({ ...client, sites: [] }, 201);
}

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const domainPattern = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/;

function validUrl(value: string) {
  if (!value) return true;
  if (value.length > 2048) return false;
  try {
    const url = new URL(value);
    return /^https?:\/\//i.test(value) && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function validDate(value: string) {
  if (!value) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

async function readWebsite(c: Ctx) {
  const body = await readBody(c, {
    name: "string", domain: "string", live_url: "string", admin_url: "string",
    renewal_date: "string", support_email: "string", revision: "number",
  });
  if (!body) return fail(c, 400, "invalid_request", "Enter valid website details.");
  const input = {
    name: body.name.trim(), domain: body.domain.trim().toLowerCase().replace(/\.$/, ""),
    live_url: body.live_url.trim(), admin_url: body.admin_url.trim(),
    renewal_date: body.renewal_date.trim(), support_email: body.support_email.trim().toLowerCase(),
  };
  if (!input.name || input.name.length > 120 || input.domain.length > 253 || !domainPattern.test(input.domain)) {
    return fail(c, 400, "invalid_request", "Enter a website name and a domain such as example.com.");
  }
  if (!validUrl(input.live_url) || !validUrl(input.admin_url)) {
    return fail(c, 400, "invalid_request", "Use an HTTP or HTTPS website link without sign-in information.");
  }
  if (!validDate(input.renewal_date) || (input.support_email && (input.support_email.length > 254 || !isEmail(input.support_email)))) {
    return fail(c, 400, "invalid_request", "Check the renewal date and support email.");
  }
  return { input, revision: body.revision };
}

function duplicateWebsite(error: unknown, c: Ctx) {
  if (isUniqueViolation(error)) return fail(c, 409, "conflict", "That domain is already saved for this client.");
  throw error;
}

export async function createWebsite(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return fail(c, 404, "not_found", "Client not found.");
  const fields = await readWebsite(c);
  if (fields instanceof Response) return fields;
  try {
    const site = await clients.addWebsite(c.env.deps.db, c.get("userId"), id, fields.input);
    if (!site) return fail(c, 404, "not_found", "Client not found.");
    return c.json(site, 201);
  } catch (error) {
    return duplicateWebsite(error, c);
  }
}

function websiteResponse(c: Ctx, site: Awaited<ReturnType<typeof clients.updateWebsite>>) {
  if (!site || site === "missing") return fail(c, 404, "not_found", "Website not found.");
  if (site === "stale") return fail(c, 409, "stale_revision", "The draft changed. Reload the website before trying again.");
  return c.json(site);
}

export async function getWebsite(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return websiteResponse(c, undefined);
  return websiteResponse(c, await clients.websiteDetail(c.env.deps.db, c.get("userId"), id));
}

function validRevision(revision: number | undefined): revision is number {
  return revision !== undefined && Number.isInteger(revision) && revision > 0 && revision <= 2147483647;
}

export async function updateWebsite(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return websiteResponse(c, undefined);
  const fields = await readWebsite(c);
  if (fields instanceof Response) return fields;
  if (!validRevision(fields.revision)) return fail(c, 400, "invalid_request", "A draft revision is required.");
  try {
    return websiteResponse(c, await clients.updateWebsite(c.env.deps.db, c.get("userId"), id, fields.revision, fields.input));
  } catch (error) {
    return duplicateWebsite(error, c);
  }
}

export async function publishWebsite(c: Ctx) {
  const id = param(c, "id");
  if (!uuid.test(id)) return websiteResponse(c, undefined);
  const body = await readBody(c, { revision: "number" });
  if (!validRevision(body?.revision)) return fail(c, 400, "invalid_request", "A draft revision is required.");
  return websiteResponse(c, await clients.publishWebsite(c.env.deps.db, c.get("userId"), id, body.revision));
}
