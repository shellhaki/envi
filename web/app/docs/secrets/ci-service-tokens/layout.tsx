import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/secrets/ci-service-tokens");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
