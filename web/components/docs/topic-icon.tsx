import { BookOpen, Cloud, Container, Download, Folder, Gauge, KeyRound, Layers, LayoutDashboard, MailPlus, Send, Server, Shield, Terminal, Users, UserCog, Workflow } from "../icons";

const topics: Record<string, typeof BookOpen> = {
  "/": BookOpen,
  "/authenticator/install": Download,
  "/authenticator/codes": KeyRound,
  "/authenticator/sync": Workflow,
  "/authenticator/backup": Folder,
  "/authenticator/security": Shield,
  "/authenticator/security/sync": Send,
  "/authenticator/security/desktop": LayoutDashboard,
  "/authenticator/security/web": Cloud,
  "/authenticator/security/phone": UserCog,
  "/secrets/security": Shield,
  "/secrets/installation": Download,
  "/secrets/quickstart": Send,
  "/secrets/concepts/projects-and-environments": Folder,
  "/secrets/concepts/secrets-and-encryption": KeyRound,
  "/secrets/concepts/client-side-encryption": Shield,
  "/secrets/concepts/access-and-permissions": Users,
  "/secrets/concepts/key-value-store": Layers,
  "/secrets/cli": Terminal,
  "/secrets/web-dashboard": LayoutDashboard,
  "/secrets/vercel": Cloud,
  "/secrets/agents": UserCog,
  "/secrets/cloudflare-workers": Cloud,
  "/secrets/docker": Container,
  "/secrets/ci-service-tokens": Workflow,
  "/secrets/invitations": MailPlus,
  "/secrets/self-hosting": Server,
  "/secrets/self-hosting/users": UserCog,
  "/secrets/self-hosting/cli": Terminal,
  "/secrets/self-hosting/operations": Gauge,
};

export default function TopicIcon({ href }: { href: string }) {
  const Icon = topics[href] ?? BookOpen;
  return <Icon />;
}
