import { cached, guarded, options, CORS } from "@/lib/api";
import { searchJobs } from "@/lib/query";
export const dynamic = "force-dynamic";
export const OPTIONS = options;

const esc = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** RSS 2.0 feed of the newest jobs; accepts the same filters as /api/v1/jobs (q, category, company, remote ...). */
export async function GET(req: Request) {
  return guarded(req, async () => {
    const s = new URL(req.url).searchParams, g = (k: string) => s.get(k) ?? undefined;
    const f = { q: g("q"), company: g("company"), category: g("category"), remote: g("remote"), hasDeadline: g("hasDeadline"), sort: "newest", limit: 50 };
    const { value } = await cached(`feed:${JSON.stringify(f)}`, 60_000, () => searchJobs(f));
    const origin = new URL(req.url).origin;
    const items = value.data.map((j) => `<item><title>${esc(`${j.title} — ${j.company.name}`)}</title><link>${esc(j.url)}</link><guid isPermaLink="false">${esc(j.id)}</guid>` +
      `<pubDate>${new Date(j.postedAt ?? j.firstSeen).toUTCString()}</pubDate><description>${esc([j.location, j.deadline ? `Closes ${new Date(j.deadline).toDateString()}` : ""].filter(Boolean).join(" · "))}</description></item>`).join("");
    return new Response(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Job Radar</title><link>${origin}</link><description>Latest jobs</description>${items}</channel></rss>`,
      { headers: { ...CORS, "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, s-maxage=60" } });
  });
}
