import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/vault/security");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
