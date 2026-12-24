import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/installation");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
