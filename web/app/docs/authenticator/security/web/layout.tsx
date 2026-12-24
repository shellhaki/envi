import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/authenticator/security/web");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
