import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/vault/move");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
