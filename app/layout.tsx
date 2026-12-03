import type { Metadata } from "next";
import { SiteSchema } from "@/components/site-schema";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Gamdir — Quality data for better AI", template: "%s | Gamdir" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: SITE_NAME,
    title: "Gamdir — Quality data for better AI",
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [{ url: "/images/gamdir-team-hero.webp", width: 1536, height: 1024, alt: "Professionals reviewing work together in a modern office" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Gamdir — Quality data for better AI",
    description: SITE_DESCRIPTION,
    images: ["/images/gamdir-team-hero.webp"],
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
  themeColor: "#080e17",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[#26d6c2] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-[#06211d]">Skip to content</a>
        <SiteSchema />
        {children}
      </body>
    </html>
  );
}
