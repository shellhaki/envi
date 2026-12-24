import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/concepts/key-value-store");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
