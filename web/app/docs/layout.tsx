import type { Metadata } from "next";
import Script from "next/script";
import { Inter } from "next/font/google";
import DocsShell from "@/components/docs/docs-shell";
import "./docs.css";
import "../(app)/ui-fixes/docs-shell.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Envi Docs", template: "%s · Envi Docs" },
  description: "Environment secrets, encrypted, scoped, and audited.",
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/apple-touch-icon.png",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning className={`${inter.variable}`}>
      <body>
        <Script id="theme" strategy="beforeInteractive">
          {`try{var v=null;try{v=localStorage.getItem('envi_theme')}catch(e){}document.documentElement.dataset.theme=(v==='dark'||v==='light')?v:((matchMedia('(prefers-color-scheme:dark)').matches)?'dark':'light')}catch(e){}`}
        </Script>
        <DocsShell>{children}</DocsShell>
      </body>
    </html>
  );
}
