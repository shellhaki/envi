import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/agents");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
