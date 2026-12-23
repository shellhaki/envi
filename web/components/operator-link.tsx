import { cookies } from "next/headers";
import { Gauge } from "lucide-react";
import { OperatorNavLink } from "@/components/sidebar-nav";
import { upstream } from "@/lib/server-api";
import { readSession, sessionCookie } from "@/lib/web-session";

/*
  The link to the operator screen, shown only to operators.

  Asked on the server, so a non-operator's HTML never contains the link at all.
  Deciding this in the browser would put the answer in a response everybody
  receives and leave the markup as the only thing hiding it.

  This is a convenience, not a control: /admin and /admin/stats both refuse on
  their own. Someone who guesses the URL still gets a 404.
*/
export default async function OperatorLink() {
  const session = readSession((await cookies()).get(sessionCookie)?.value);
  if (!session) return null;

  // A failure here means "no link", never a broken sidebar: the operator
  // screen is not worth taking the dashboard down for.
  const response = await upstream("/admin/whoami", {
    headers: { Authorization: `Bearer ${session.access}` },
    signal: AbortSignal.timeout(1500),
  }).catch(() => null);
  if (!response?.ok) return null;

  // No group label of its own: Instance sits under Administration in the
  // sidebar, next to Users/Billing.
  return (
    <OperatorNavLink>
      <Gauge aria-hidden="true" />
      <span className="nav-label">Instance</span>
    </OperatorNavLink>
  );
}
