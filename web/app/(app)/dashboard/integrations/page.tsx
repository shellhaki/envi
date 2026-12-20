"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Cloud, Container, Globe, MessageSquarePlus, Route, Send, Server, Triangle, Workflow } from "@/components/icons";

/*
  Integrations gallery, styled after Neon's console page: sections with big
  icon tiles and a scroll-spy rail. Only real paths are listed — managed sync
  has not shipped, so every card points at the guide for doing it today
  (the workers CLI, service tokens in CI, envi run in Docker, or Copy all
  pasted into a platform's environment screen). No connected accounts are
  invented here.
*/

type Card = {
  id: string;
  name: string;
  icon: typeof Cloud;
  blurb: ReactNode;
  action: { label: string; href: string; external?: boolean };
};

const DOCS = "https://docs.envisecrets.com";

const SECTIONS: { id: string; title: string; cards: Card[] }[] = [
  {
    id: "featured",
    title: "Featured",
    cards: [
      {
        id: "cloudflare-workers",
        name: "Cloudflare Workers",
        icon: Cloud,
        blurb: <>Send this environment’s secrets straight to your Worker with <code>envi workers push</code>, through your own wrangler.</>,
        action: { label: "Read guide", href: DOCS + "/cloudflare-workers", external: true },
      },
      {
        id: "github-actions",
        name: "GitHub Actions",
        icon: Workflow,
        blurb: <>Run your build with a scoped service token: <code>envi run</code> injects the secrets and nothing is written to disk.</>,
        action: { label: "Read guide", href: DOCS + "/ci-service-tokens", external: true },
      },
      {
        id: "docker",
        name: "Docker",
        icon: Container,
        blurb: <>The same image in every environment: one <code>ENVI_TOKEN</code> variable, no .env baked into a layer.</>,
        action: { label: "Read guide", href: DOCS + "/docker", external: true },
      },
    ],
  },
  {
    id: "deploy",
    title: "Deploy",
    cards: [
      {
        id: "vercel",
        name: "Vercel",
        icon: Triangle,
        blurb: <>Copy the whole environment from the Secrets page and paste it into Vercel’s environment variables.</>,
        action: { label: "How Copy all works", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "netlify",
        name: "Netlify",
        icon: Globe,
        blurb: <>Copy the whole environment from the Secrets page and paste it into Netlify’s environment variables.</>,
        action: { label: "How Copy all works", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "render",
        name: "Render",
        icon: Server,
        blurb: <>Copy the whole environment from the Secrets page and paste it into Render’s environment variables.</>,
        action: { label: "How Copy all works", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "railway",
        name: "Railway",
        icon: Route,
        blurb: <>Copy the whole environment from the Secrets page and paste it into Railway’s variables.</>,
        action: { label: "How Copy all works", href: DOCS + "/web-dashboard", external: true },
      },
      {
        id: "fly",
        name: "Fly.io",
        icon: Send,
        blurb: <>Copy the whole environment from the Secrets page and paste it into Fly’s secrets.</>,
        action: { label: "How Copy all works", href: DOCS + "/web-dashboard", external: true },
      },
    ],
  },
];

export default function IntegrationsPage() {
  const [active, setActive] = useState(SECTIONS[0]?.id ?? "");

  useEffect(() => {
    const observed = SECTIONS.map((s) => document.getElementById("ig-" + s.id)).filter((el): el is HTMLElement => el !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id.replace(/^ig-/, ""));
        }
      },
      { rootMargin: "-30% 0px -60% 0px" },
    );
    observed.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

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

      <div className="ig-layout">
        <div className="ig-sections">
          {SECTIONS.map((section) => (
            <section key={section.id} id={"ig-" + section.id} className="ig-section" aria-labelledby={"ig-title-" + section.id}>
              <h2 id={"ig-title-" + section.id}>{section.title}</h2>
              <div className="ig-grid">
                {section.cards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <article key={card.id} className="ig-card">
                      <div className="ig-tile" aria-hidden="true"><Icon /></div>
                      <div className="ig-body">
                        <p><strong>{card.name}.</strong> {card.blurb}</p>
                        <a
                          className="button secondary ig-action"
                          href={card.action.href}
                          {...(card.action.external ? { target: "_blank", rel: "noreferrer" } : {})}
                        >
                          {card.action.label}
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        <nav className="ig-rail" aria-label="Integration categories">
          {SECTIONS.map((section) => (
            <a key={section.id} href={"#ig-" + section.id} aria-current={active === section.id ? "true" : undefined}>
              {section.title}
            </a>
          ))}
        </nav>
      </div>
    </main>
  );
}
