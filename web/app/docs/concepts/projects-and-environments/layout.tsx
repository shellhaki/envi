import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/concepts/projects-and-environments");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
