import "@/components/toast.css";
import { ToastProvider } from "@/components/toast";
import { docMetadata } from "@/lib/doc-preview";
import "../mobile-forms.css";
import type { Metadata, Viewport } from "next";
import ThemeHead from "@/components/theme-head";
import { Inter } from "next/font/google";
import DocsShell from "@/components/docs/docs-shell";
import PingbackWidget from "@/components/pingback-widget";
import "./docs.css";
import "../(app)/ui-fixes/docs-shell.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export const metadata: Metadata = {
  ...docMetadata("/"),
  title: { default: "Envi Docs", template: "%s · Envi Docs" },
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
      <head><ThemeHead /></head>
      <body>
        <ToastProvider><DocsShell>{children}</DocsShell></ToastProvider>
        <PingbackWidget />
      </body>
    </html>
  );
}
