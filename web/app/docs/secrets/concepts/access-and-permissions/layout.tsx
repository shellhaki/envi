import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/concepts/access-and-permissions");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
