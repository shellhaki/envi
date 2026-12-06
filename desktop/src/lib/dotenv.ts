// Small helpers for secrets as text: .env files, search and times. Copied from web/lib/utils.ts so the two
// clients read and write .env files the same way.

export function filterKeys(values: Record<string, string>, query: string) {
  const needle = query.trim().toLowerCase();
  return Object.keys(values).filter((key) => key.toLowerCase().includes(needle)).sort();
}

// Turns a .env body into pairs. Skips blank lines, comments and lines whose key is not a valid name;
// accepts `export `, `=` inside values and quoted values.
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const body = line.startsWith("export ") ? line.slice(7).trimStart() : line;
    const eq = body.indexOf("=");
    if (eq < 1) continue;
    const key = body.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(key)) continue;
    let value = body.slice(eq + 1).trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) {
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else {
      const comment = value.indexOf(" #");
      if (comment >= 0) value = value.slice(0, comment).trimEnd();
    }
    out[key] = value;
  }
  return out;
}

// The inverse of parseDotenv, keys sorted. Values with newlines, quotes or edge spaces are quoted.
export function formatDotenv(values: Record<string, string>): string {
  return Object.keys(values).sort()
    .map((key) => `${key}=${quoteValue(values[key])}`)
    .join("\n");
}

function quoteValue(value: string): string {
  if (!value || (!/["\\\n\r]/.test(value) && value.trim() === value)) return value;
  return JSON.stringify(value);
}

// An ISO time as "3m ago".
export function relativeTime(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!then) return "";
  const secs = Math.max(0, Math.round((now - then) / 1000));
  if (secs < 45) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.round(months / 12)}y ago`;
}

// A valid secret name for the API: 1 to 256 characters, no `=`, newline or null byte.
export function keyProblem(key: string): string {
  if (!key) return "Enter a name.";
  if (key.length > 256) return "Names are at most 256 characters.";
  if (/[=\n\r\0]/.test(key)) return "Names can't contain =, line breaks or null bytes.";
  return "";
}
