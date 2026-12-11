import { redirect } from "next/navigation";
import AccountPassword from "@/components/account-password";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import TwoStep from "@/components/two-step";
import { account, instance } from "@/lib/server-api";
import { needsSecuring } from "@/lib/secure-account";

// Before the dashboard on Envi Cloud: choose your own password (in place of the temporary one, or a first
// one), then turn on two-step sign-in. Each step reloads this page, which shows what is left.
export default async function SecureAccountPage() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth?next=/secure-account");
  if (!needsSecuring(user, server)) redirect("/dashboard");
  const choosePassword = !user.PasswordSet || user.DefaultPassword;

  return <main className="auth-page"><header><Brand /><LogoutButton /></header><section className="auth-box">
    <span className="kicker">Step {choosePassword ? 1 : 2} of 2</span>
    {choosePassword ? <>
      <h1>Choose your password</h1>
      <p>It unlocks the keys that protect your secrets. Envi never sees it. At least 10 characters.</p>
      <AccountPassword email={user.Email} isSet={false} />
    </> : <>
      <h1>Turn on two-step sign-in</h1>
      <p>After your password and the emailed code, Envi asks for a code from an authenticator app on your phone. A stolen password and a stolen inbox together are then still not enough.</p>
      <TwoStep enabled={false} keyInSession={user.KeyInSession} />
    </>}
  </section></main>;
}
