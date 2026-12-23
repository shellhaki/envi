import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/self-hosting/operations");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
