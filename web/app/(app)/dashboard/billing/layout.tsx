/*
  A self-hosted instance has no billing: everything on it is free. The page
  itself explains that where billing would be — no silent redirect away.
*/
export default function BillingLayout({ children }: { children: React.ReactNode }) {
  return children;
}