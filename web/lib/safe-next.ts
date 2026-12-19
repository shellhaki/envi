// safeNext: parse-based same-origin check for ?next= redirect targets.
// A leading-slash string check is not enough: "///evil.com", "/\evil.com" and
// "/\/evil.com" all parse (WHATWG URL) to https://evil.com, and "/%2f%2fevil.com"
// decodes to a protocol-relative URL. Reject backslash / whitespace / control
// chars outright, then require the parsed URL to stay on the dummy base origin
// and keep only pathname + search + hash.
const BASE = "https://app.invalid";
const FORBIDDEN = /[\s\\\u0000-\u001f\u007f-\u009f]/;
const ENCODED_SEPARATOR = /%(?:2f|5c)/i;

export function parseSafeNext(value: unknown): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  if (!value.startsWith("/")) return undefined;
  if (FORBIDDEN.test(value)) return undefined;
  if (ENCODED_SEPARATOR.test(value)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return undefined;
  }
  if (FORBIDDEN.test(decoded)) return undefined;
  try {
    if (new URL(decoded, BASE).origin !== BASE) return undefined;
    const url = new URL(value, BASE);
    if (url.origin !== BASE) return undefined;
    return url.pathname + url.search + url.hash;
  } catch {
    return undefined;
  }
}

export function safeNext(value: unknown, fallback = "/dashboard"): string {
  return parseSafeNext(value) ?? fallback;
}

export const getSafeNext = safeNext;
export const safeNextPath = parseSafeNext;
export default safeNext;
