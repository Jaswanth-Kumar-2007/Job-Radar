import { siteUrl } from "@/lib/site";
import Link from "next/link";
import "./globals.css";
import SiteHeader from "@/components/SiteHeader";
import UserProvider from "@/components/UserProvider";
import Keepalive from "@/components/Keepalive";

export const metadata = {
  metadataBase: new URL(siteUrl()),
  openGraph: { siteName: "Job Radar", type: "website" },
  alternates: { types: { "application/rss+xml": "/api/v1/feed" } },
  title: { default: "Job Radar — live jobs from company career sites", template: "%s · Job Radar" },
  description: "Jobs aggregated automatically from thousands of company career sites, with real closing dates, company profiles, an open API and AI tools.",
};

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <UserProvider>
          <Keepalive />
          <SiteHeader />
          <main className="wrap">{children}</main>
          <footer className="wrap foot muted small">
            Job data comes from public company career pages and job-board APIs. Always confirm details on the company site. ·{" "}
            <Link href="/docs">Open API</Link> · <a href="/api/v1/feed">RSS</a>
          </footer>
        </UserProvider>
      </body>
    </html>
  );
}
