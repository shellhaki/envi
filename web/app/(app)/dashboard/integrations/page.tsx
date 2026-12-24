import Image from "next/image";
import { SECRETS_DOCS_URL } from "@/lib/site";
import VercelPanel from "./vercel-panel";

const GUIDES = [
  { id: "cloudflare-workers", name: "Cloudflare Workers", path: "/cloudflare-workers" },
  { id: "github-actions", name: "GitHub Actions", path: "/ci-service-tokens" },
  { id: "docker", name: "Docker", path: "/docker" },
];

function Logo({ id }: { id: string }) {
  return (
    <span className="ig-tile" aria-hidden="true">
      <Image src={`/integrations/${id}.png`} alt="" width={20} height={20} className="ig-logo" unoptimized />
    </span>
  );
}

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ vercel?: string }>;
}) {
  const { vercel } = await searchParams;
  return (
    <main className="ig-page" id="main-content" tabIndex={-1}>
      <div className="ig-head">
        <h1>Integrations</h1>
        <a
          className="button ghost"
          href="https://github.com/shellhaki/envi/issues/new?title=Integration%20request"
          target="_blank"
          rel="noreferrer"
        >
          Request an integration
        </a>
      </div>

      <section className="ig-card" aria-labelledby="ig-vercel">
        <div className="ig-card-heading">
          <Logo id="vercel" />
          <h2 id="ig-vercel">Vercel</h2>
          <a href={SECRETS_DOCS_URL + "/vercel"} target="_blank" rel="noreferrer">
            Read guide
          </a>
        </div>
        <VercelPanel outcome={vercel} />
      </section>

      <section className="ig-guides" aria-labelledby="ig-guides">
        <h2 id="ig-guides">Set up with the CLI</h2>
        <ul>
          {GUIDES.map(({ id, name, path }) => (
            <li key={id}>
              <a href={SECRETS_DOCS_URL + path} target="_blank" rel="noreferrer">
                <Logo id={id} />
                <strong>{name}</strong>
                <span>Read guide</span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
