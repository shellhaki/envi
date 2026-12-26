export function filterKeys(values: Record<string, string>, query: string) {
  const needle = query.toLowerCase();
  return Object.keys(values).filter((key) => key.toLowerCase().includes(needle)).sort();
}

export function initials(email = "") {
  return email.slice(0, 2).toUpperCase() || "EN";
}

// parseDotenv turns a .env file body into key/value pairs. It tolerates blank
// lines, `#` comments, an optional `export ` prefix, `=` inside values, and
// single/double-quoted values (with basic escapes in double quotes). Keys that
// are not valid env identifiers are skipped so a stray line can't poison the set.
export function parseDotenv(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const body = line.startsWith("export ") ? line.slice(7).trimStart() : line;
    const equalsAt = body.indexOf("=");
    if (equalsAt < 1) continue;
    const key = body.slice(0, equalsAt).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(key)) continue;
    let value = body.slice(equalsAt + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else {
      const comment = value.indexOf(" #");
      if (comment >= 0) value = value.slice(0, comment).trimEnd();
    }
    values[key] = value;
  }
  return values;
}

// generateSecret fills a value field with a random string: letters, digits,
// hyphen and underscore, so the result pastes anywhere without escaping.
const SECRET_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function generateSecret(length = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => SECRET_ALPHABET[byte % SECRET_ALPHABET.length]).join("");
}

// putSecrets merges pairs into one environment's snapshot, so callers can write
// the same secrets to several environments in turn. Returns how many it wrote.
export async function putSecrets(
  api: <T>(path: string, init?: RequestInit) => Promise<T>,
  envId: string,
  incoming: Record<string, string>,
  rotateKeys: string[] = [],
): Promise<number> {
  const snapshot = await api<{ values?: Record<string, string>; revision?: number }>(`/environments/${envId}/secrets/snapshot`);
  const values = { ...(snapshot.values ?? {}), ...incoming };
  await api(`/environments/${envId}/secrets/snapshot`, { method: "PUT", body: JSON.stringify({ values, expected_revision: snapshot.revision ?? 0, ...(rotateKeys.length ? {rotate_keys: rotateKeys} : {}) }) });
  return Object.keys(incoming).length;
}

// formatDotenv is the inverse of parseDotenv: key/value pairs back into a .env
// file body, keys sorted so the same set always renders the same text. It
// matches what `envi pull` writes, so a value copied from the dashboard and one
// pulled by the CLI are byte-identical.
export function formatDotenv(values: Record<string, string>): string {
  return Object.keys(values).sort()
    .map((key) => `${key}=${quoteValue(values[key])}`)
    .join("\n");
}

// quoteValue decides whether a value can be written bare. Newlines are the case
// that matters: a private key written raw spreads across lines and the file no
// longer parses. Leading and trailing spaces are quoted for the same reason —
// parsing trims them, so writing them bare loses them.
function quoteValue(value: string): string {
  if (!value || (!/["\\\n\r]/.test(value) && value.trim() === value)) return value;
  return JSON.stringify(value);
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!then) return "";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.round(months / 12)}y ago`;
}
