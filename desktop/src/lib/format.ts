// Small display helpers shared by the pages.

const SYMBOL: Record<string, string> = { USD: "$", NGN: "₦" };

// Minor units (cents, kobo) as money. Whole naira drop the decimals, as on the website.
export function money(minor: number, currency: string) {
  const digits = currency === "NGN" && minor % 100 === 0 ? 0 : 2;
  return `${SYMBOL[currency] ?? ""}${(minor / 100).toLocaleString("en", { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// The same labels as the web dashboard's activity page.
const ACTIONS: Record<string, string> = { "secret.read": "Read secrets", "secret.write": "Updated secrets", "secret.delete": "Deleted a secret" };
export function actionLabel(action: string) {
  return ACTIONS[action] || action.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

export function actionKind(action: string): "read" | "write" | "delete" {
  return action.includes("delete") ? "delete" : action.includes("write") ? "write" : "read";
}

// Expiry choices for keys and tokens, in days; 0 never expires.
export const EXPIRY = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "0", label: "Never expires" },
];

export const PERMISSIONS = [
  { value: "read", label: "Read: view and pull" },
  { value: "write", label: "Write: push and change" },
  { value: "manage", label: "Manage: invite and manage access" },
];

// Rows of the compare view: every name across the environments, and how its values line up.
export type CompareRow = { key: string; values: (string | undefined)[]; state: "same" | "different" | "missing" };

export function compareRows(snaps: Record<string, string>[]): CompareRow[] {
  const keys = new Set<string>();
  for (const s of snaps) for (const k of Object.keys(s)) keys.add(k);
  return [...keys].sort().map((key) => {
    const values = snaps.map((s) => (key in s ? s[key] : undefined));
    const state = values.some((v) => v === undefined) ? "missing" : values.every((v) => v === values[0]) ? "same" : "different";
    return { key, values, state };
  });
}

// A loose match for the command menu: every word of the query appears in the text.
export function matches(text: string, query: string) {
  const hay = text.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
