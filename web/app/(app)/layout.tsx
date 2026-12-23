import { ConfirmationProvider } from "@/components/confirmation";
import "@/components/toast.css";
import { ToastProvider } from "@/components/toast";
import "../mobile-forms.css";
import type { Metadata, Viewport } from "next";
import ThemeHead from "@/components/theme-head";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./ui-fixes/index.css";

// One sans for everything. Headings differentiate by weight and tight
// tracking rather than by a second, rounder typeface — that contrast is what
// separates a precision tool from a friendly-startup template.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const viewport: Viewport = { interactiveWidget: "resizes-content" };

export const metadata: Metadata = {
  title: "Envi Dashboard",
  description: "Manage projects, environments, secrets, and access.",
  icons: { icon: [{ url: "/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/favicon-192.png", sizes: "192x192", type: "image/png" }], apple: "/apple-touch-icon.png" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head><ThemeHead /></head>
      <body className="min-h-full flex flex-col">
        <ToastProvider><ConfirmationProvider>{children}</ConfirmationProvider></ToastProvider>
      </body>
    </html>
  );
}
