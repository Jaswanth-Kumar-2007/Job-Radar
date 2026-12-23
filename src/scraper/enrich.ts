// Fills in company descriptions automatically from Wikipedia (CC BY-SA; we store the source title for attribution).
import { pool } from "../lib/db";
import { getJson, getText, sleep } from "./http";

const norm = (s: string) => s.toLowerCase().replace(/\b(inc|llc|ltd|corp|corporation|co|company|group|holdings|technologies|labs)\b\.?/g, "").replace(/[^a-z0-9]+/g, "");
const COMPANYISH = /\b(company|corporation|firm|startup|software|technology|platform|manufacturer|brand|bank|provider|developer|multinational|business|retailer|maker|network|services|trading|fintech|studio|publisher|laboratory)\b/i;

export async function wikipediaSummary(name: string): Promise<{ text: string; title: string } | null> {
  const q = encodeURIComponent(`${name} company`);
  const s = await getJson<{ query: { search: { title: string }[] } }>(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&srlimit=4&format=json&origin=*`, 2);
  const want = norm(name);
  for (const hit of s.query.search) {
    const t = norm(hit.title.replace(/\(.*?\)/g, ""));
    if (!t || (t !== want && !(want.length >= 5 && t.startsWith(want)))) continue;
    const sum = await getJson<{ type: string; extract?: string; title: string }>(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`, 2);
    if (sum.type !== "standard" || !sum.extract || !COMPANYISH.test(sum.extract)) continue;
    const sentences = sum.extract.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [sum.extract];
    return { text: sentences.slice(0, 3).join("").trim().slice(0, 600), title: sum.title };
  }
  return null;
}

/** Fallback: the company's own homepage meta description (title/og:description). */
export async function websiteSummary(website: string): Promise<string | null> {
  const html = (await getText(website, 1)).slice(0, 400_000);
  const meta = (name: string) => new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i").exec(html)?.[1] ?? new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${name}["']`, "i").exec(html)?.[1];
  const t = (meta("og:description") ?? meta("description") ?? "").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
  return t.length >= 50 && t.length <= 400 && !/cookie|enable javascript|just a moment|access denied|404|not found/i.test(t) ? t : null;
}

/** Find a company's own site: try slug/name based domains and accept one only if its page actually mentions the company. */
export async function guessWebsite(name: string, slug: string): Promise<string | null> {
  const base = [...new Set([slug, name].map((x) => x.toLowerCase().replace(/\b(inc|llc|ltd|corp|group|holdings|technologies|labs)\b/g, "").replace(/[^a-z0-9]/g, "")).filter((x) => x.length >= 3))];
  const want = norm(name);
  for (const b of base) for (const tld of ["com", "io", "ai", "co"]) {
    try {
      const html = (await getText(`https://${b}.${tld}`, 1)).slice(0, 150_000).toLowerCase().replace(/[^a-z0-9<>\s]/g, "");
      const title = /<title[^>]*>([^<]*)</.exec(html)?.[1] ?? "";
      if (want && (norm(title).includes(want) || (html.match(new RegExp(want.slice(0, 12), "g")) ?? []).length >= 3)) return `https://${b}.${tld}`;
    } catch { /* not a live site */ }
  }
  return null;
}

/** Enrich up to `limit` companies that lack a description. Never throws. */
export async function enrichBatch(limit = 8): Promise<number> {
  let done = 0;
  try {
    const { rows } = await pool.query(
      `SELECT key, name, slug, website FROM companies WHERE description IS NULL AND enabled AND (enrich_attempted IS NULL OR enrich_attempted < now() - interval '30 days')
       ORDER BY job_count DESC LIMIT $1`, [limit]);
    for (const r of rows) {
      let text: string | null = null, src: string | null = null;
      if (!r.website) { try { r.website = await guessWebsite(r.name, r.slug); if (r.website) await pool.query(`UPDATE companies SET website=$2 WHERE key=$1 AND website IS NULL`, [r.key, r.website]); } catch { /* ignore */ } }
      try { const w = await wikipediaSummary(r.name); if (w) { text = w.text; src = `wikipedia:${w.title}`; } } catch { /* network hiccup: try again next cycle */ continue; }
      if (!text && r.website) { try { const w = await websiteSummary(r.website); if (w) { text = w; src = `website:${new URL(r.website).hostname}`; } } catch { /* unreachable site */ } }
      await pool.query(`UPDATE companies SET description=COALESCE($2, description), description_source=COALESCE($3, description_source), enrich_attempted=now() WHERE key=$1`, [r.key, text, src]);
      done++; await sleep(300);
    }
  } catch { /* DB or network issue: skip this cycle */ }
  return done;
}
