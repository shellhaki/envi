import VercelPanel from "./vercel-panel";
import type { ReactNode } from "react";
import Image from "next/image";
import Categories from "./categories";
import { MessageSquarePlus } from "@/components/icons";

type Card = {
  id: string;
  name: string;

  blurb: ReactNode;
  action: { label: string; href: string; external?: boolean };
};

const DOCS = "https://docs.envisecrets.com";

const SECTIONS: { id: string; title: string; description: string; cards: Card[] }[] = [
  {
    id: "deployment-platforms",
    title: "Deployment platforms",
    description: "Set up environment variables on the platform that hosts your app.",
    cards: [
      {
        id: "vercel",
        name: "Vercel",
        blurb: <>Connect Vercel to your Envi workspace. Import only the projects you select, then enable sync and redeploy per environment.</>,
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "cloudflare-workers",
        name: "Cloudflare Workers",
        blurb: <>Send this environment’s secrets straight to your Worker with <code>envi workers push</code>, through your own wrangler.</>,
        action: { label: "Read guide", href: DOCS + "/cloudflare-workers", external: true },
      },
      {
        id: "netlify",
        name: "Netlify",
        blurb: <>Copy the whole environment from the Secrets page and paste it into Netlify’s environment variables.</>,
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "render",
        name: "Render",
        blurb: <>Copy the whole environment from the Secrets page and paste it into Render’s environment variables.</>,
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "railway",
        name: "Railway",
        blurb: <>Copy the whole environment from the Secrets page and paste it into Railway’s variables.</>,
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "fly",
        name: "Fly.io",
        blurb: <>Copy the whole environment from the Secrets page and paste it into Fly’s secrets.</>,
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "pxxl",
        name: "Pxxl",
        blurb: <>Manage environment variables for your apps on Pxxl.</>,
        action: { label: "Visit Pxxl", href: "https://pxxl.app", external: true },
      },
    ],
  },
  {
    id: "workflows",
    title: "Workflows",
    description: "Run CI builds and containers with Envi secrets.",
    cards: [
      {
        id: "github-actions",
        name: "GitHub Actions",
        blurb: <>Run your build with a scoped service token: <code>envi run</code> injects the secrets and nothing is written to disk.</>,
        action: { label: "Read guide", href: DOCS + "/ci-service-tokens", external: true },
      },
      {
        id: "docker",
        name: "Docker",
        blurb: <>The same image in every environment: one <code>ENVI_TOKEN</code> variable, no .env baked into a layer.</>,
        action: { label: "Read guide", href: DOCS + "/docker", external: true },
      },
    ],
  },
];

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<{ vercel?: string }> }) {
  const { vercel } = await searchParams;
  return (
    <main className="ig-page" id="main-content" tabIndex={-1}>
      <div className="ig-head">
        <div>
          <h1>Integrations</h1>
          <p className="dashboard-sub">Manage deployments and workflows for your workspace.</p>
        </div>
        <a
          className="button ghost ig-suggest"
          href="https://github.com/shellhaki/envi/issues/new?title=Integration%20request"
          target="_blank"
          rel="noreferrer"
        >
          <MessageSquarePlus aria-hidden="true" />Suggest an integration
        </a>
      </div>

      <Categories>
        {SECTIONS.map((section) => (
          <section key={section.id} id={"ig-" + section.id} className="ig-section" aria-labelledby={"ig-title-" + section.id}>
            <header>
              <h2 id={"ig-title-" + section.id} className="sr-only">{section.title}</h2>
              <p>{section.id==="workflows"?"No workflow connectors are available yet. Use the CLI guides to get started.":section.description}</p>
            </header>
            <div className="ig-grid">
              {section.cards.map(({ id, name, blurb, action }) => (
                <article key={id} className={id === "vercel" ? "ig-card ig-vercel-card" : "ig-card"}>
                  <div className="ig-card-heading">
                    <div className="ig-tile" aria-hidden="true">
                      <Image src={`/integrations/${id}.png`} alt="" width={28} height={28} className="ig-logo" unoptimized />
                    </div>
                    <h3>{name}</h3>
                  </div>
                  {id==="vercel" && <p>{blurb}</p>}
                  {id === "vercel" ? <VercelPanel outcome={vercel} /> : <>
                    <span className="ig-status">Coming soon</span>
                    <div className="ig-links">
                      <a href={"https://github.com/shellhaki/envi/issues/new?title="+encodeURIComponent("Notify me about "+name)}
                        aria-label={"Notify me about "+name+" via GitHub"} target="_blank" rel="noreferrer">Notify me</a>
                      {(section.id==="workflows" || id==="cloudflare-workers") &&
                        <a href={action.href} target="_blank" rel="noreferrer">{action.label}</a>}
                    </div>
                  </>}
                </article>
              ))}
            </div>
          </section>
        ))}
      </Categories>
    </main>
  );
}
