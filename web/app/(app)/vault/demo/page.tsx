import type { Metadata } from "next";
import Brand from "@/components/brand";
import Handoff from "./handoff";
import "./handoff.css";

export const metadata: Metadata = {
  title: "Your website details | Envi Vault",
  description: "A sample website handoff for Palm & Flour.",
  robots: { index: false, follow: false },
};

export default function HandoffPage() {
  return <div className="handoff">
    <header className="handoff-top"><div>
      <div className="handoff-brand"><Brand /><span>Vault</span></div>
      <span className="handoff-badge">Sample portal</span>
    </div></header>
    <main className="handoff-main">
      <Handoff />
    </main>
  </div>;
}
