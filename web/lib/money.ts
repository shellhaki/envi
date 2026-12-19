// Formats integer minor units (cents/kobo) in the account's currency. Kept out of the billing
// page itself: Next.js route files may only export the framework's names, and the page test
// needs this helper.
export function money(minor: unknown, currency?: string): string | null {
  if (typeof minor !== "number" || !Number.isSafeInteger(minor) || minor < 0) return null;
  const cents = minor % 100;
  const whole = (minor - cents) / 100;
  const code = typeof currency === "string" ? currency.toUpperCase() : undefined;
  const symbol = code === "NGN" ? "₦" : code === "USD" ? "$" : null;
  if (!symbol) return null;
  return `${symbol}${whole.toLocaleString("en")}.${String(cents).padStart(2, "0")}`;
}
