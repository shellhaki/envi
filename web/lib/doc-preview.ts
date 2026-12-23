import type { Metadata } from "next";
import { findDoc } from "./docs-nav";
import { DOCS_URL } from "./site";

export function docPreviewPath(slug: string) {
  return "/docs-preview/" + (slug.slice(1).replaceAll("/", "-") || "index") + ".png";
}

export function docMetadata(slug: string): Metadata {
  const doc = findDoc(slug);
  if (!doc || doc.page.slug !== slug) throw new Error(`Unknown documentation page: ${slug}`);
  const { title, description } = doc.page;
  const url = DOCS_URL + slug;
  const image = { url: DOCS_URL + docPreviewPath(slug), width: 1200, height: 630, alt: title + ". " + description };
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { url, type: "article", siteName: "Envi Docs", title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}
