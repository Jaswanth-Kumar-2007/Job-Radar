// Career-website scraper for sites with no API. Finds job pages via sitemap or listing page,
// then reads schema.org JobPosting JSON-LD (includes validThrough = the real closing date).
import type { RawJob, CompanyRow, FetchResult, FetchCtx } from "./types";
import { getText, stripHtml, sleep, MAX_DESC } from "./http";

export function jobPostings(html: string): any[] {
  const out: any[] = [];
  const re = /<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  const walk = (n: any) => {
    if (!n) return;
    if (Array.isArray(n)) return n.forEach(walk);
    if (typeof n !== "object") return;
    const t = n["@type"];
    if (t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"))) out.push(n);
    if (n["@graph"]) walk(n["@graph"]);
  };
  for (let m; (m = re.exec(html)); ) { try { walk(JSON.parse(m[1].trim())); } catch { /* skip bad JSON */ } }
  return out;
}

function loc(j: any): string | null {
  const l = [j.jobLocation].flat().filter(Boolean).map((x: any) => {
    const a = x.address ?? {};
    return [a.addressLocality, a.addressRegion, a.addressCountry?.name ?? a.addressCountry].filter(Boolean).join(", ");
  }).filter(Boolean);
  return l.length ? l.join("; ") : null;
}
const dt = (v?: string) => { const d = v ? new Date(v) : null; return d && !isNaN(+d) ? d : null; };

export function toRaw(p: any, pageUrl: string): RawJob {
  const url = typeof p.url === "string" && p.url.startsWith("http") ? p.url : pageUrl;
  return {
    externalId: String(p.identifier?.value ?? p.identifier ?? url), title: stripHtml(String(p.title ?? "")), url,
    location: loc(p), remote: p.jobLocationType === "TELECOMMUTE",
    description: p.description ? stripHtml(String(p.description)).slice(0, MAX_DESC) : null,
    postedAt: dt(p.datePosted), deadline: dt(p.validThrough),
  };
}

export async function discoverUrls(c: CompanyRow, fetchHtml: (u: string) => Promise<string>): Promise<string[]> {
  const cfg = c.config;
  const pat = new RegExp(cfg.linkPattern ?? "job|career|position|opening", "i");
  const urls = new Set<string>();
  const sitemaps = [cfg.sitemap].filter(Boolean) as string[];
  for (let i = 0; i < sitemaps.length && i < 20; i++) { // follow sitemap indexes
    const xml = await getText(sitemaps[i]);
    for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
      const u = m[1].replace(/&amp;/g, "&");
      if (/\.xml(\.gz)?$/i.test(u)) sitemaps.push(u); else if (pat.test(u)) urls.add(u);
    }
  }
  if (!cfg.sitemap && cfg.url) {
    const html = await fetchHtml(cfg.url);
    for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
      try { const u: string = new URL(m[1].replace(/&amp;/g, "&"), cfg.url).href; if (pat.test(u) && u !== cfg.url) urls.add(u); } catch { /* bad href */ }
    }
  }
  return [...urls].slice(0, cfg.maxJobs ?? 300);
}

export async function scrapeCareerSite(c: CompanyRow, ctx: FetchCtx): Promise<FetchResult> {
  const cfg = c.config, max = cfg.maxJobs ?? 300;
  const jobs = new Map<string, RawJob>();
  if (cfg.url) { try { for (const p of jobPostings(await getText(cfg.url))) { const r = toRaw(p, cfg.url); jobs.set(r.url, r); } } catch (e) { if (!cfg.sitemap) throw e; } }
  const all = await discoverUrls(c, getText);
  const queue = all.filter((u) => !jobs.has(u) && !ctx.known.has(u));
  const knownUrls = all.filter((u) => ctx.known.has(u));
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let u: string | undefined; (u = queue.shift()); ) {
      try { for (const p of jobPostings(await getText(u))) { const r = toRaw(p, u); jobs.set(r.url, r); } } catch { /* skip page */ }
      await sleep(250); // be polite
    }
  }));
  if (!jobs.size && !knownUrls.length) throw new Error("no JobPosting data found (site may be JS-rendered: use ats 'browser')");
  return { jobs: [...jobs.values()], complete: all.length < max };
}
