import { fail, type Ctx } from "../http";
import { listActivity } from "../services/vaultActivity";

export async function list(c: Ctx) {
  const before = c.req.query("before");
  if (before !== undefined && (!/^[1-9]\d{0,18}$/.test(before) || BigInt(before) > 9223372036854775807n)) {
    return fail(c, 400, "invalid_request", "Invalid activity cursor.");
  }
  return c.json(await listActivity(c.env.deps.db, c.get("userId"), before ?? null));
}
