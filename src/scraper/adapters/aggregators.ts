import type { Adapter, RawJob } from "../types";
import { getJson, postJson, stripHtml, sleep, MAX_DESC } from "../http";

/**
 * Job-aggregator APIs. Each job carries its real employer (`company`), so the ingest layer attaches it to that company
 * and links it to the same opening if we already know it from the company's own career site (see job_sources).
 * Terms of use (checked when integrating): Remotive - max ~4 calls/day, listings delayed 24h, must link back to the original URL (we do);
 * Arbeitnow, The Muse - free public APIs, no key needed; Adzuna, Jooble - free keys required (env vars, see .env.example).
 */
const d = (v?: string | number | null) => { if (!v) return null; const x = new Date(v); return isNaN(+x) ? null : x; };
const txt = (h?: string | null) => (h ? stripHtml(h).slice(0, MAX_DESC) : null);

export const remotive: Adapter = {
  async fetchJobs() {
    const j = await getJson<{ jobs: any[] }>("https://remotive.com/api/remote-jobs?limit=500");
    return { complete: false, jobs: j.jobs.map((x): RawJob => ({
      externalId: String(x.id), title: x.title, company: x.company_name, location: x.candidate_required_location || "Remote", remote: true,
      url: x.url, description: txt(x.description), postedAt: d(x.publication_date),
    })) };
  },
};

export const arbeitnow: Adapter = {
  async fetchJobs(_c) {
    const out: RawJob[] = [];
    for (let page = 1; page <= 6; page++) {
      const j = await getJson<{ data: any[] }>(`https://www.arbeitnow.com/api/job-board-api?page=${page}`);
      if (!j.data?.length) break;
      for (const x of j.data) out.push({ externalId: x.slug, title: x.title, company: x.company_name, location: x.location, remote: !!x.remote, url: x.url, description: txt(x.description), postedAt: d(x.created_at ? x.created_at * 1000 : null) });
      await sleep(400);
    }
    return { complete: false, jobs: out };
  },
};

export const themuse: Adapter = {
  async fetchJobs() {
    const out: RawJob[] = [];
    for (const cat of ["Software%20Engineering", "Data%20Science", "Data%20and%20Analytics", "Computer%20and%20IT", "Hardware%20Engineering", "Science%20and%20Engineering"]) {
      for (let page = 0; page < 5; page++) {
        const k = process.env.MUSE_API_KEY;
        const j = await getJson<{ results: any[]; page_count: number }>(`https://www.themuse.com/api/public/jobs?category=${cat}&page=${page}${k ? `&api_key=${k}` : ""}`);
        for (const x of j.results ?? []) out.push({ externalId: String(x.id), title: x.name, company: x.company?.name, location: (x.locations ?? []).map((l: any) => l.name).join("; ") || null,
          remote: (x.locations ?? []).some((l: any) => /flexible|remote/i.test(l.name)), url: x.refs?.landing_page, description: txt(x.contents), postedAt: d(x.publication_date) });
        if (page + 1 >= (j.page_count ?? 0)) break;
        await sleep(300);
      }
    }
    return { complete: false, jobs: out.filter((x) => x.url && x.company) };
  },
};

/** Adzuna: free key from developer.adzuna.com. Covers India (`in`) and many other countries. Predicted (estimated) salaries are ignored. */
export const adzuna: Adapter = {
  async fetchJobs(c) {
    const id = process.env.ADZUNA_APP_ID, key = process.env.ADZUNA_APP_KEY;
    if (!id || !key) throw new Error("ADZUNA_APP_ID / ADZUNA_APP_KEY not set");
    const countries: string[] = (c.config.countries as string[]) ?? ["in", "us", "gb"], queries: string[] = (c.config.queries as string[]) ?? ["software engineer", "data scientist", "machine learning", "intern", "embedded", "quantitative"];
    const out: RawJob[] = [];
    for (const cc of countries) for (const q of queries) for (let page = 1; page <= 2; page++) {
      const j = await getJson<{ results: any[] }>(`https://api.adzuna.com/v1/api/jobs/${cc}/search/${page}?app_id=${id}&app_key=${key}&results_per_page=50&what=${encodeURIComponent(q)}&max_days_old=14&content-type=application/json`);
      for (const x of j.results ?? []) out.push({ externalId: String(x.id), title: x.title?.replace(/<\/?strong>/g, ""), company: x.company?.display_name, location: x.location?.display_name, url: x.redirect_url,
        description: txt(x.description), postedAt: d(x.created),
        salary: x.salary_min && x.salary_max && String(x.salary_is_predicted) === "0" ? { min: x.salary_min, max: x.salary_max, currency: ({ in: "INR", us: "USD", gb: "GBP" } as Record<string, string>)[cc] ?? "USD", period: "year" } : null });
      await sleep(300);
    }
    return { complete: false, jobs: out.filter((x) => x.company && x.url) };
  },
};

/** Jooble: free key from jooble.org/api/about. */
export const jooble: Adapter = {
  async fetchJobs(c) {
    const key = process.env.JOOBLE_API_KEY;
    if (!key) throw new Error("JOOBLE_API_KEY not set");
    const locations: string[] = (c.config.locations as string[]) ?? ["India", "Bengaluru", "Hyderabad", "Pune"], queries: string[] = (c.config.queries as string[]) ?? ["software engineer", "intern", "data scientist"];
    const out: RawJob[] = [];
    for (const location of locations) for (const keywords of queries) {
      const j = await postJson<{ jobs: any[] }>(`https://jooble.org/api/${key}`, { keywords, location, page: 1 });
      for (const x of j.jobs ?? []) out.push({ externalId: String(x.id), title: x.title, company: x.company, location: x.location, url: x.link, description: txt(x.snippet), postedAt: d(x.updated) });
      await sleep(500);
    }
    return { complete: false, jobs: out.filter((x) => x.company && x.url) };
  },
};

/** Workable's public widget API (the same one their hosted career pages use). */
export const workable: Adapter = {
  async fetchJobs(c, ctx) {
    const list: any[] = [];
    let token: string | undefined;
    for (let i = 0; i < 20; i++) {
      const j = await postJson<{ results: any[]; nextPage?: string }>(`https://apply.workable.com/api/v3/accounts/${c.slug}/jobs`, { query: "", location: [], department: [], worktype: [], remote: [], ...(token ? { token } : {}) });
      list.push(...(j.results ?? []));
      if (!j.nextPage) break; token = j.nextPage; await sleep(250);
    }
    let fetched = 0;
    const jobs: RawJob[] = [];
    for (const x of list) {
      const job: RawJob = { externalId: x.shortcode, title: x.title, remote: !!x.remote || x.workplace === "remote", location: [x.location?.city, x.location?.region, x.location?.country].filter(Boolean).join(", ") || null,
        url: `https://apply.workable.com/${c.slug}/j/${x.shortcode}/`, postedAt: d(x.published) };
      if (!ctx.known.has(job.externalId) && fetched < 80) { try { const det = await getJson<any>(`https://apply.workable.com/api/v2/accounts/${c.slug}/jobs/${x.shortcode}`, 2); job.description = txt([det.description, det.requirements, det.benefits].filter(Boolean).join("\n")); fetched++; await sleep(200); } catch { /* list data is enough */ } }
      jobs.push(job);
    }
    return { jobs, complete: true };
  },
};
