import VercelPanel from "./vercel-panel";
import Image from "next/image";
import Categories from "./categories";
import { MessageSquarePlus } from "@/components/icons";

type Card = {
  id: string;
  name: string;
  action: { label: string; href: string; external?: boolean };
};

const DOCS = "https://docs.envisecrets.com";
const SECTIONS: { id: string; title: string; cards: Card[] }[] = [
  {
    id: "deployment-platforms",
    title: "Deployment platforms",
    cards: [
      {
        id: "vercel",
        name: "Vercel",
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "cloudflare-workers",
        name: "Cloudflare Workers",
        action: { label: "Read guide", href: DOCS + "/cloudflare-workers", external: true },
      },
      {
        id: "netlify",
        name: "Netlify",
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "render",
        name: "Render",
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "railway",
        name: "Railway",
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "fly",
        name: "Fly.io",
        action: { label: "Manual setup guide", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "pxxl",
        name: "Pxxl",
        action: { label: "Visit Pxxl", href: "https://pxxl.app", external: true },
      },
    ],
  },
  {
    id: "workflows",
    title: "Workflows",
    cards: [
      {
        id: "github-actions",
        name: "GitHub Actions",
        action: { label: "Read guide", href: DOCS + "/ci-service-tokens", external: true },
      },
      {
        id: "docker",
        name: "Docker",
        action: { label: "Read guide", href: DOCS + "/docker", external: true },
      },
    ],
  },
];

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ vercel?: string }>;
}) {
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
          <MessageSquarePlus aria-hidden="true" />
          Suggest an integration
        </a>
      </div>

      <Categories>
        {SECTIONS.map((section) => (
          <section
            key={section.id}
            id={"ig-" + section.id}
            className="ig-section"
            aria-labelledby={"ig-title-" + section.id}
          >
            <header>
              {section.id === "workflows" && <p>Workflow connectors are coming soon. You can use the CLI guides today.</p>}
              <h2 id={"ig-title-" + section.id} className="sr-only">
                {section.title}
              </h2>
            </header>
            <div className="ig-grid">
              {section.cards.map(({ id, name, action }) => (
                <article key={id} className={id === "vercel" ? "ig-card ig-vercel-card" : "ig-card"}>
                  <div className="ig-card-heading">
                    <div className="ig-tile" aria-hidden="true">
                      <Image
                        src={`/integrations/${id}.png`}
                        alt=""
                        width={28}
                        height={28}
                        className="ig-logo"
                        unoptimized
                      />
                    </div>
                    <h3>{name}</h3>
                    {id !== "vercel" && <span className="ig-status">Coming soon</span>}
                    {id === "vercel" && (
                      <a className="button ghost" href={DOCS + "/vercel"} target="_blank" rel="noreferrer">
                        Read guide
                      </a>
                    )}
                  </div>
                  {id === "vercel" ? (
                    <VercelPanel outcome={vercel} />
                  ) : (
                    <>
                      <div className="ig-links">
                        <a
                          href={
                            "https://github.com/shellhaki/envi/issues/new?title=" +
                            encodeURIComponent("Notify me about " + name)
                          }
                          aria-label={"Notify me about " + name + " via GitHub"}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Notify me
                        </a>
                        {(section.id === "workflows" || id === "cloudflare-workers") && (
                          <a href={action.href} target="_blank" rel="noreferrer">
                            {action.label}
                          </a>
                        )}
                      </div>
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))}
      </Categories>
    </main>
  );
}
