import { BookOpen, Cloud, Container, Download, Folder, Gauge, KeyRound, Layers, LayoutDashboard, MailPlus, Send, Server, Shield, Terminal, Users, UserCog, Workflow } from "../icons";

const topics: Record<string, typeof BookOpen> = {
  "/": BookOpen,
  "/installation": Download,
  "/quickstart": Send,
  "/concepts/projects-and-environments": Folder,
  "/concepts/secrets-and-encryption": KeyRound,
  "/concepts/client-side-encryption": Shield,
  "/concepts/access-and-permissions": Users,
  "/concepts/key-value-store": Layers,
  "/cli": Terminal,
  "/web-dashboard": LayoutDashboard,
  "/vercel": Cloud,
  "/agents": UserCog,
  "/cloudflare-workers": Cloud,
  "/docker": Container,
  "/ci-service-tokens": Workflow,
  "/invitations": MailPlus,
  "/self-hosting": Server,
  "/self-hosting/users": UserCog,
  "/self-hosting/cli": Terminal,
  "/self-hosting/operations": Gauge,
};

export default function TopicIcon({ href }: { href: string }) {
  const Icon = topics[href] ?? BookOpen;
  return <Icon />;
}
