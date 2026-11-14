import type { Metadata } from "next";
import { SiteSchema } from "@/components/site-schema";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Gamdir — Annotation qualification and practice", template: "%s | Gamdir" },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large" } },
  openGraph: {
    type: "website",
    locale: "en_US",
    siteName: SITE_NAME,
    title: "Gamdir — Annotation qualification and practice",
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [{ url: "/images/gamdir-team-hero.webp", width: 1536, height: 1024, alt: "Professionals reviewing work together in a modern office" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Gamdir — Annotation qualification and practice",
    description: SITE_DESCRIPTION,
    images: ["/images/gamdir-team-hero.webp"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">
        <SiteSchema />
        {children}
      </body>
    </html>
  );
}
