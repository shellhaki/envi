import Link from "next/link";
import { redirect } from "next/navigation";
import Brand from "@/components/brand";

// /auth/callback is where GitHub lands after approval. It only renders the
// failure cards: a valid code and state hand off to the callback API route,
// which alone may write the session cookie, then lands on the dashboard.
export default async function CallbackPage({ searchParams }: { searchParams: Promise<{ code?: string | string[]; state?: string | string[]; error?: string | string[] }> }) {
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  if (error === "password") {
    return <Failed title="This account uses a password" detail="Sign in with your password instead of GitHub." />;
  }
  if (error && error !== "password") {
    return <Failed title="GitHub sign-in was cancelled" detail="No access was granted. Try GitHub again, or sign in with your email instead." />;
  }
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  const state = Array.isArray(params.state) ? params.state[0] : params.state;
  if (!code || !state) {
    return <Failed title="That sign-in link is incomplete" detail="Start again from the sign-in page." />;
  }
  redirect(`/api/auth/github/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`);
}

function Failed({ title, detail }: { title: string; detail: string }) {
  return <main className="auth-split auth-split-solo">
    <section className="auth-card">
      <header><Brand /></header>
      <div className="auth-body">
        <h1>{title}</h1>
        <p>{detail}</p>
        <Link className="button accent large" href="/auth">Back to sign-in</Link>
      </div>
    </section>
  </main>;
}
