import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { MessageSquarePlus } from "@/components/icons";

type Card = {
  id: string;
  name: string;
  available?: boolean;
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
        blurb: <>Copy secrets from Envi and add them to the corresponding Vercel environment.</>,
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

export default function IntegrationsPage() {
  return (
    <main className="ig-page" id="main-content" tabIndex={-1}>
      <div className="ig-head">
        <div>
          <h1>Integrations</h1>
          <nav className="ig-crumb" aria-label="Breadcrumb">
            <Link href="/dashboard/projects">All projects</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">Integrations</span>
          </nav>
        </div>
        <a
          className="button primary ig-suggest"
          href="https://github.com/shellhaki/envi/issues/new?title=Integration%20request"
          target="_blank"
          rel="noreferrer"
        >
          <MessageSquarePlus aria-hidden="true" />Suggest an integration
        </a>
      </div>

      <nav className="ig-categories" aria-label="Integration categories">
        {SECTIONS.map((section) => (
          <a key={section.id} href={"#ig-" + section.id}>{section.title}</a>
        ))}
      </nav>

      <div className="ig-sections">
        {SECTIONS.map((section) => (
          <section key={section.id} id={"ig-" + section.id} className="ig-section" aria-labelledby={"ig-title-" + section.id}>
            <header>
              <h2 id={"ig-title-" + section.id}>{section.title}</h2>
              <p>{section.description}</p>
            </header>
            <div className="ig-grid">
              {section.cards.map(({ id, name, blurb, action, available }) => (
                <article key={id} className="ig-card">
                  <div className="ig-card-heading">
                    <div className="ig-tile" aria-hidden="true">
                      <Image src={`/integrations/${id}.png`} alt="" width={28} height={28} className="ig-logo" unoptimized />
                    </div>
                    <h3>{name}</h3>
                  </div>
                  <p>{blurb}</p>
                  {available ? (
                    <a className="button secondary ig-action" href={action.href}
                      aria-label={`${action.label} for ${name}`}
                      {...(action.external ? { target: "_blank", rel: "noreferrer" } : {})}>
                      {action.label}
                    </a>
                  ) : <span className="ig-status">Coming soon</span>}
                </article>
              ))}
            </div>
          </section>
        ))}
      </div>
    </main>
  );
}
