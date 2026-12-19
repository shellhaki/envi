import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inline, longDate, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { POSTS, postBySlug } from "@/lib/blog";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return POSTS.map((post) => ({ slug: post.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  return post ? { title: `${post.title} · Envi`, description: post.summary } : {};
}

export default async function BlogPost({ params }: Params) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();
  return <div className="site-page">
    <SiteHeader />
    <main id="main" tabIndex={-1} className="changelog blog-post">
      <nav aria-label="Blog"><Link className="text-link blog-back blog-text-link" href="/blog">All posts</Link></nav>
      <header>
        <p className="blog-meta"><time dateTime={post.date}>{longDate(post.date)}</time><span aria-hidden="true">·</span><span className="blog-byline">{post.author}</span></p>
        <h1>{post.title}</h1>
      </header>
      {post.sections.map((section, i) => <section key={`${post.slug}-${i}`}>
        {section.heading && <h2>{section.heading}</h2>}
        {section.blocks.map((block, j) => typeof block === "string"
          ? <p key={`${post.slug}-${i}-${j}`}>{inline(block)}</p>
          : <ul key={`${post.slug}-${i}-${j}`}>{block.list.map((item, k) => <li key={`${i}-${j}-${k}`}>{inline(item)}</li>)}</ul>)}
      </section>)}
      <Link className="text-link blog-back blog-text-link" href="/blog">All posts</Link>
    </main>
    <SiteFooter />
  </div>;
}
