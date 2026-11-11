import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gamdir | AI Task Network",
  description:
    "Gamdir connects verified AI trainers with US clients. Annotation, prompt engineering and RLHF work, paid in USD.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
