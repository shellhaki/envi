import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { inline, longDate, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { POSTS, postBySlug } from "@/lib/blog";

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  return post ? { title: `${post.title} · Envi`, description: post.summary } : {};
}

export default async function BlogPost({ params }: Params) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();
  return <div className="site-page">
    <SiteHeader />
    <main className="changelog blog-post">
      <Link className="text-link" href="/blog">All posts</Link>
      <header>
        <time dateTime={post.date}>{longDate(post.date)}</time>
        <h1>{post.title}</h1>
        <p className="blog-byline">{post.author}</p>
      </header>
      {post.sections.map((section, i) => <section key={i}>
        {section.heading && <h2>{section.heading}</h2>}
        {section.blocks.map((block, j) => typeof block === "string"
          ? <p key={j}>{inline(block)}</p>
          : <ul key={j}>{block.list.map((item) => <li key={item}>{inline(item)}</li>)}</ul>)}
      </section>)}
    </main>
    <SiteFooter />
  </div>;
}
