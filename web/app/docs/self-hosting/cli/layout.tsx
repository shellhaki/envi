import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/self-hosting/cli");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
