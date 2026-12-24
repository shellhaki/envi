import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/vault/devices");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
