import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://gamdir.vercel.app"),
  title: "Gamdir | Verified annotation, without access fees",
  description: "Qualify for Gamdir with a verified annotation credential or a ten-task applied assessment. No access fees, no referrals, and sample briefs clearly labeled.",
  openGraph: {
    title: "Gamdir | Annotation quality starts with judgment",
    description: "A free, qualification-first annotation network. No referral program or hidden access charges.",
    images: ["/images/gamdir-team-hero.webp"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
