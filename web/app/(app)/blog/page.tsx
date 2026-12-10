import type { Metadata } from "next";
import Link from "next/link";
import { longDate, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { POSTS } from "@/lib/blog";

export const metadata: Metadata = {
  title: "Blog · Envi",
  description: "News and write-ups from the people who build Envi.",
};

export default function Blog() {
  return <div className="site-page">
    <SiteHeader />
    <main className="changelog blog">
      <div className="changelog-head">
        <span className="kicker">Blog</span>
        <h1>From the Envi team</h1>
        <p>What we build, why, and what we got wrong.</p>
      </div>
      {POSTS.map((post) => <article className="blog-card" key={post.slug}>
        <time dateTime={post.date}>{longDate(post.date)}</time>
        <h2><Link href={`/blog/${post.slug}`}>{post.title}</Link></h2>
        <p>{post.summary}</p>
        <Link className="text-link" href={`/blog/${post.slug}`}>Read it</Link>
      </article>)}
    </main>
    <SiteFooter />
  </div>;
}
