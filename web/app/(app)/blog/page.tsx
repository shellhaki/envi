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
    <main id="main" tabIndex={-1} className="changelog blog">
      <div className="changelog-head">
        <h1>Blog</h1>
        <p>News and write-ups from the people who build Envi.</p>
      </div>
      {POSTS.length ? POSTS.map((post) => <article className="blog-card" key={post.slug}>
        <time dateTime={post.date}>{longDate(post.date)}</time>
        <h2><Link href={`/blog/${post.slug}`} aria-label={`Read: ${post.title}`}>{post.title}</Link></h2>
        <p>{post.summary}</p>
      </article>) : <div className="blog-empty"><h2>No posts yet</h2><p>Nothing has been published. Check back soon.</p></div>}
    </main>
    <SiteFooter />
  </div>;
}
