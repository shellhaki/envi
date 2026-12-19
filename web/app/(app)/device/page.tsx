import Brand from "@/components/brand";
import ThemeToggle from "@/components/theme-toggle";
import { account, upstream } from "@/lib/server-api";
import { readSession, sessionCookie } from "@/lib/web-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DeviceForm from "./device-form";

const DEVICE_CODE = /^[A-Za-z0-9-]{4,64}$/;
const DEVICE_NEXT = /^\/device(?:\?code=([A-Za-z0-9-]{4,64}))?$/;

// Rebuild the post-login next URL from a validated code; never echo the raw
// form value, which startsWith("/device") would let through with any suffix.
function deviceNext(rawNext: string) {
  const code = DEVICE_NEXT.exec(rawNext)?.[1];
  return code ? `/device?code=${encodeURIComponent(code)}` : "/device";
}

// Sign out (same upstream + cookie steps as the /api/auth/logout route), then
// return to sign-in with the device next URL so a different account can be used.
async function switchAccount(formData: FormData) {
  "use server";
  const rawNext = String(formData.get("next") ?? "");
  const next = deviceNext(rawNext);
  const store = await cookies();
  const session = readSession(store.get(sessionCookie)?.value);
  if (session) {
    try {
      await upstream("/auth/logout", { method: "POST", body: JSON.stringify({ refresh_token: session.refresh }) });
    } catch {
      // The local cookie is deleted below regardless, so switching still works.
    }
  }
  store.delete(sessionCookie);
  redirect(`/auth?next=${encodeURIComponent(next)}`);
}

export default async function DevicePage({ searchParams }: { searchParams: Promise<{ code?: string | string[] }> }) {
  const raw = (await searchParams).code;
  const rawCode = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  // Cap and validate at the edge: an unbounded code must never reach a URL.
  const code = DEVICE_CODE.test(rawCode) ? rawCode : "";
  const user = await account();
  const next = code ? `/device?code=${encodeURIComponent(code)}` : "/device";
  if (!user) {
    // Bounce through login, then return here with the code still in the URL.
    redirect(`/auth?next=${encodeURIComponent(next)}`);
  }
  return (
    <main className="auth-page">
      <header><Brand /><ThemeToggle /></header>
      <section className="auth-box device-card" aria-labelledby="device-title">
        <span className="kicker">Device authorization</span>
        <h1 id="device-title" tabIndex={-1}>Authorize device</h1>
        <p className="device-account">Signed in as <strong className="device-email">{user.Email}</strong></p>
        <p>Enter the code shown in your terminal to authorize the Envi CLI on this device.</p>
        <p className="device-warning" role="note">Only approve a code you started yourself from the Envi CLI.</p>
        {!code && <p role="status">No terminal code was provided. Return to your terminal, start an Envi CLI login, then open the link it prints to come back here.</p>}
        {code && <DeviceForm initialCode={code} />}
        <form action={switchAccount}>
          <input type="hidden" name="next" value={next} />
          <button type="submit" className="text-link">Use a different account</button>
        </form>
      </section>
    </main>
  );
}
