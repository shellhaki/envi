import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Brand from "@/components/brand";
import ClientPortal from "./portal";
import "../../vault/demo/handoff.css";
import "./portal.css";

export const metadata: Metadata = {
  title: "Your website details | Envi Vault",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function PortalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) notFound();
  return <div className="handoff">
    <header className="handoff-top"><div>
      <div className="handoff-brand"><Brand /><span>Vault</span></div>
      <span className="handoff-badge">Client portal</span>
    </div></header>
    <main className="handoff-main"><ClientPortal key={id} id={id} /></main>
  </div>;
}
