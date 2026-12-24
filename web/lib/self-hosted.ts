import { upstream, type Instance } from "@/lib/server-api";

// Asks the API once, for at most two seconds. If it can't answer, the public page is shown: a self-hosted
// instance whose API is down then briefly shows it too, which is logged.
async function check() {
  try {
    const response = await upstream("/instance", { signal: AbortSignal.timeout(2000) });
    if (response.ok) return ((await response.json()) as Instance).sign_in === "password";
    console.error(`[site] instance check returned ${response.status}; showing the public page`);
  } catch (error) {
    console.error("[site] instance check failed; showing the public page", error);
  }
  return false;
}

// The answer never changes for a deployment, so it is kept for a minute and shared by everyone waiting for it.
let kept: { answer: Promise<boolean>; until: number } | null = null;

export function isSelfHosted() {
  const now = Date.now();
  if (!kept || kept.until <= now) kept = { answer: check(), until: now + 60_000 };
  return kept.answer;
}
