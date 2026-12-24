import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/cloudflare-workers");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
