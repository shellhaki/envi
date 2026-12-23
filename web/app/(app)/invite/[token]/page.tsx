import { instance } from "@/lib/server-api";
import Invite from "./invite";

export default async function InvitePage() {
  return <Invite enviAuth={Boolean((await instance()).auth)} />;
}
