import { siteUrl } from "@/lib/site";
import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/v1/ai", "/status"] }], sitemap: `${base}/sitemap.xml` };
}
