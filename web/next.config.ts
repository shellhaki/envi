import createMDX from "@next/mdx";
import type { NextConfig } from "next";

// Standalone output emits .next/standalone with a self-contained server.js: the Docker image runs it,
// and OpenNext builds the Cloudflare Worker from it. Images are served as they are, since the Worker has no optimizer.
const nextConfig: NextConfig = {
  // The docs pages (app/docs) are .mdx.
  devIndicators: false,
  pageExtensions: ["ts", "tsx", "mdx"],
  output: "standalone",
  images: { unoptimized: true },
  // Settings moved inside the dashboard. Browsers keep the #section when they follow this.
  redirects: async () => [{ source: "/settings", destination: "/dashboard/account", permanent: false }],
};

// remark-gfm draws the tables. It is named, not imported, because Turbopack takes only plain values.
export default createMDX({ options: { remarkPlugins: ["remark-gfm"] } })(nextConfig);
