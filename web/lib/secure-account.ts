import type { Instance } from "@/lib/server-api";

type Account = { PasswordSet: boolean; DefaultPassword: boolean; TwoFactor: boolean; KeyInSession: boolean; HasRecoveryKey?: boolean };

// needsSecuring: on Envi Cloud, someone without a password of their own, or without two-step sign-in, sets
// them up before the dashboard. Two-step sign-in needs the key the sign-up flow puts in the first session,
// so a session without one (an email-code or GitHub sign-in) isn't held up for it.
export function needsSecuring(user: Account, server: Instance): boolean {
  if (!server.passwords || server.sign_in === "password") return false;
  // Envi Auth keeps the password. A new key has no recovery key until its owner makes one here. An authenticator
  // app isn't asked for until Envi Authenticator exists.
  if (server.auth) return user.KeyInSession && !user.HasRecoveryKey;
  return !user.PasswordSet || user.DefaultPassword || (!user.TwoFactor && user.KeyInSession);
}
