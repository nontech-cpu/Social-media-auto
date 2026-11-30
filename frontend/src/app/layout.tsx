import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SocialMediaAI — Instagram AI Planner & Auto-Poster",
  description:
    "AI Instagram Business & Google Business Profile studio with analytics, best-time heatmaps, trending hashtags, and smart auto-posting.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="space-canvas min-h-screen text-slate-900 antialiased selection:bg-emerald-500/20 selection:text-emerald-900">
        {children}
      </body>
    </html>
  );
}
