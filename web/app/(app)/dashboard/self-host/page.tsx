import { redirect } from "next/navigation";
import { account, instance } from "@/lib/server-api";
import Setup from "./setup";

export default async function SelfHost() {
  const [user, server] = await Promise.all([account(), instance()]);
  if (!user || server.sign_in === "password") redirect("/dashboard");
  return <Setup email={user.Email} />;
}
