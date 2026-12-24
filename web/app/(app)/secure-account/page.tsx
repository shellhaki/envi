import { redirect } from "next/navigation";
import Brand from "@/components/brand";
import LogoutButton from "@/components/logout-button";
import { account, instance } from "@/lib/server-api";
import { needsSecuring } from "@/lib/secure-account";
import SecureFlow from "./secure-flow";

// Before the dashboard on Envi Cloud: what the account still needs, as one guided flow. Steps already
// done are left out.
export default async function SecureAccountPage() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user) redirect("/auth?next=/secure-account");
  if (!needsSecuring(user, server)) redirect("/dashboard");
  const needsPassword = !server.auth && (!user.PasswordSet || user.DefaultPassword);
  return <main className="auth-page secure-page">
    <header><Brand /><div className="secure-page-actions"><LogoutButton /></div></header>
    <SecureFlow needsPassword={needsPassword} needsTwoFactor={!server.auth && !user.TwoFactor} needsRecoveryKey={Boolean(server.auth) && !user.HasRecoveryKey} needsCurrent={user.DefaultPassword && !user.KeyInSession} />
  </main>;
}
