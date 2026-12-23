import { docMetadata } from "@/lib/doc-preview";

export const metadata = docMetadata("/invitations");

export default function DocLayout({ children }: { children: React.ReactNode }) {
  return children;
}
