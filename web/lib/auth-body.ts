// authBody reads a sign-in request's JSON body and keeps only the named string fields, so the web
// app forwards a small, known shape to the API instead of whatever the browser sent.
export async function authBody(request: Request, fields: string[]): Promise<string | null> {
  const text = await request.text();
  if (text.length > 4096) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const out: Record<string, string> = {};
  for (const field of fields) {
    const value = (parsed as Record<string, unknown>)[field];
    if (typeof value !== "string" || value.length > 512) return null;
    out[field] = value;
  }
  return JSON.stringify(out);
}

type Field = "string" | "number" | "boolean";

// typedBody is authBody for bodies with numbers and booleans too (the Argon2id settings, remember_device).
// A missing string becomes "", a missing boolean false; a missing number is refused.
export async function typedBody(request: Request, fields: Record<string, Field>): Promise<string | null> {
  const text = await request.text();
  if (text.length > 4096) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const out: Record<string, string | number | boolean> = {};
  for (const [field, type] of Object.entries(fields)) {
    const value = (parsed as Record<string, unknown>)[field] ?? (type === "string" ? "" : type === "boolean" ? false : undefined);
    if (typeof value !== type) return null;
    if (type === "string" && (value as string).length > 512) return null;
    if (type === "number" && !Number.isInteger(value)) return null;
    out[field] = value as string | number | boolean;
  }
  return JSON.stringify(out);
}

export const badBody = () => Response.json({ code: "invalid_request", error: "invalid request" }, { status: 400 });
