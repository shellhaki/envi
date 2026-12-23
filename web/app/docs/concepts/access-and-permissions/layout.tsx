import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/concepts/access-and-permissions");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
