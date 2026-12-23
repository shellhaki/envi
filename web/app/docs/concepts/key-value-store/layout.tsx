import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/concepts/key-value-store");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
