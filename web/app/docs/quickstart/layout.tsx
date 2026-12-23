import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/quickstart");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
