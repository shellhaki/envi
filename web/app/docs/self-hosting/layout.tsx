import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/self-hosting");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
