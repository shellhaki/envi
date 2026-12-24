import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/docker");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
