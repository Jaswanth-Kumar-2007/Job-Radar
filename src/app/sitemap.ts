import type { MetadataRoute } from "next";
import { pool } from "@/lib/db";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.SITE_URL ?? "http://localhost:3000";
  const out: MetadataRoute.Sitemap = [{ url: base, changeFrequency: "hourly" }, { url: `${base}/companies` }, { url: `${base}/docs` }];
  try {
    const c = await pool.query(`SELECT key FROM companies WHERE enabled AND job_count > 0 ORDER BY job_count DESC LIMIT 5000`);
    for (const r of c.rows) out.push({ url: `${base}/companies/${r.key}`, changeFrequency: "daily" });
    const j = await pool.query(`SELECT id, last_seen FROM jobs WHERE status='open' ORDER BY COALESCE(posted_at, first_seen) DESC LIMIT 20000`);
    for (const r of j.rows) out.push({ url: `${base}/jobs/${encodeURIComponent(r.id)}`, lastModified: r.last_seen });
  } catch { /* DB down: serve the static part */ }
  return out;
}
