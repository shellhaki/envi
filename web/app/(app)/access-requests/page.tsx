import { redirect } from "next/navigation";

// The link in an access request email. Requests are listed on the Access page.
export default function AccessRequests() {
  redirect("/dashboard/sharing");
}
