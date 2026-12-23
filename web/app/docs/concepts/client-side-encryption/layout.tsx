import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/concepts/client-side-encryption");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
