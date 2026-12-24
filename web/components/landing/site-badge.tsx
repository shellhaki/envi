import { siCloudflare, siFigma, siGithub, siGoogle, siNotion, siNpm, siSpotify, siStripe, siVercel } from "simple-icons";

const ICONS = { GitHub: siGithub, Cloudflare: siCloudflare, Google: siGoogle, Stripe: siStripe, npm: siNpm, Vercel: siVercel, Notion: siNotion, Figma: siFigma, Spotify: siSpotify };

export type SiteName = keyof typeof ICONS;

// The logo of a well-known site, in one colour, for the example windows.
export default function SiteBadge({ name }: { name: SiteName }) {
  return <span className="site-badge"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={ICONS[name].path} /></svg></span>;
}
