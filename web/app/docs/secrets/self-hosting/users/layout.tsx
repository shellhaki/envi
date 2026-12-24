import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/self-hosting/users");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
