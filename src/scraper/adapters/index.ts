import type { Adapter, Ats, CompanyRow, RawJob } from "../types";
import { RateLimitError, getJson, getText, postJson, stripHtml, sleep, MAX_DESC } from "../http";
import { scrapeCareerSite } from "../web";
import { adzuna, arbeitnow, jooble, remotive, themuse, workable } from "./aggregators";

const d = (v?: string | number | null) => { if (!v) return null; const x = new Date(v); return isNaN(+x) ? null : x; };
const txt = (h?: string | null) => (h ? stripHtml(h).slice(0, MAX_DESC) : null);
const done = (jobs: RawJob[], complete = true) => ({ jobs, complete });

const greenhouse: Adapter = {
  async fetchJobs(c) {
    const j = await getJson<{ jobs: any[] }>(`https://boards-api.greenhouse.io/v1/boards/${c.slug}/jobs?content=true`);
    return done(j.jobs.map((x) => ({
      externalId: String(x.id), title: x.title, location: x.location?.name, url: x.absolute_url,
      description: txt(x.content), postedAt: d(x.first_published ?? x.updated_at),
    })));
  },
};

const lever: Adapter = {
  async fetchJobs(c) {
    const j = await getJson<any[]>(`https://api.lever.co/v0/postings/${c.slug}?mode=json`);
    return done(j.map((x) => ({
      externalId: x.id, title: x.text, location: x.categories?.location, remote: x.workplaceType === "remote",
      url: x.hostedUrl, description: x.descriptionPlain ? String(x.descriptionPlain).slice(0, MAX_DESC) : null, postedAt: d(x.createdAt),
    })));
  },
};

const ashby: Adapter = {
  async fetchJobs(c) {
    const j = await getJson<{ jobs: any[] }>(`https://api.ashbyhq.com/posting-api/job-board/${c.slug}`);
    return done(j.jobs.filter((x) => x.isListed !== false).map((x) => ({
      externalId: x.id, title: x.title, location: x.location, remote: !!x.isRemote,
      url: x.jobUrl, description: x.descriptionPlain ? String(x.descriptionPlain).slice(0, MAX_DESC) : null, postedAt: d(x.publishedAt),
    })));
  },
};

const smartrecruiters: Adapter = {
  async fetchJobs(c, ctx) {
    const out: any[] = [];
    for (let off = 0; off < 2000; off += 100) {
      const j = await getJson<{ content: any[]; totalFound: number }>(
        `https://api.smartrecruiters.com/v1/companies/${c.slug}/postings?limit=100&offset=${off}`);
      out.push(...j.content);
      if (off + 100 >= j.totalFound) break;
    }
    const jobs: RawJob[] = out.map((x) => ({
      externalId: x.id, title: x.name, location: x.location?.fullLocation, remote: !!x.location?.remote,
      url: `https://jobs.smartrecruiters.com/${c.slug}/${x.id}`, postedAt: d(x.releasedDate),
    }));
    let fetched = 0; // the list has no description: fetch details for new jobs only, a bounded number per run (host pacing applies)
    for (const j of jobs) {
      if (ctx.known.has(j.externalId) || fetched >= 80) continue;
      try {
        const det = await getJson<any>(`https://api.smartrecruiters.com/v1/companies/${c.slug}/postings/${j.externalId}`, 2);
        const sec = det.jobAd?.sections ?? {};
        j.description = txt(["companyDescription", "jobDescription", "qualifications", "additionalInformation"].map((k) => sec[k]?.title ? `<h3>${sec[k].title}</h3>${sec[k].text ?? ""}` : sec[k]?.text ?? "").join("<br/>")) || null;
      } catch (e) { if (e instanceof RateLimitError) throw e; }
      fetched++;
    }
    return done(jobs);
  },
};

// Workday: slug = "tenant|wdN|site" encoded in config {tenant, wd, site}
const workday: Adapter = {
  async fetchJobs(c, ctx) {
    const { tenant, wd, site } = c.config;
    const base = `https://${tenant}.${wd}.myworkdayjobs.com`;
    const list: any[] = [];
    let total = 0;
    for (let off = 0; off < 2000; off += 20) {
      const j = await postJson<{ total: number; jobPostings: any[] }>(`${base}/wday/cxs/${tenant}/${site}/jobs`, { appliedFacets: {}, limit: 20, offset: off, searchText: "" });
      if (off === 0) total = j.total;
      if (!j.jobPostings?.length) break;
      list.push(...j.jobPostings);
      if (list.length >= total) break;
    }
    const now = Date.now();
    const jobs: RawJob[] = list.filter((x) => x.externalPath).map((x) => {
      const m = /(\d+)\+?\s+Days?/i.exec(x.postedOn ?? "");
      const days = /today/i.test(x.postedOn ?? "") ? 0 : /yesterday/i.test(x.postedOn ?? "") ? 1 : m ? Number(m[1]) : null;
      return { externalId: x.externalPath as string, title: x.title, location: x.locationsText,
        url: `${base}/en-US/${site}${x.externalPath}`, postedAt: days == null ? null : new Date(now - days * 864e5) };
    });
    let fetched = 0; // descriptions only for jobs not yet stored (capped per run; the rest come on later runs)
    for (const j of jobs) {
      if (ctx.known.has(j.externalId) || fetched >= 120) continue;
      try {
        const det = await getJson<any>(`${base}/wday/cxs/${tenant}/${site}${j.externalId}`, 2);
        const i = det.jobPostingInfo ?? {};
        j.description = txt(i.jobDescription); if (i.startDate) j.postedAt = d(i.startDate); if (i.location) j.location = i.location;
        j.remote = /remote/i.test(i.remoteType ?? "") || /remote/i.test(j.location ?? "");
      } catch { /* keep without description */ }
      fetched++; await sleep(150);
    }
    return done(jobs, list.length >= total);
  },
};

// Eightfold-powered career sites (e.g. Netflix). config: {host, domain}
const eightfold: Adapter = {
  async fetchJobs(c, ctx) {
    const { host, domain } = c.config;
    const all: any[] = [];
    for (let start = 0; start < 2000; start += 10) {
      const j = await getJson<{ positions: any[]; count: number }>(`https://${host}/api/apply/v2/jobs?domain=${domain}&start=${start}&num=10`);
      if (!j.positions?.length) break;
      all.push(...j.positions);
      if (all.length >= j.count) break;
    }
    const jobs: RawJob[] = all.map((x) => ({
      externalId: String(x.id), title: x.name ?? x.posting_name, location: (x.locations ?? [x.location]).filter(Boolean).join("; "),
      remote: x.work_location_option === "remote", url: x.canonicalPositionUrl ?? `https://${host}/careers/job/${x.id}`,
      postedAt: x.t_create ? new Date(x.t_create * 1000) : null, description: txt(x.job_description) }));
    let fetched = 0;
    for (const j of jobs) {
      if (j.description || ctx.known.has(j.externalId) || fetched >= 100) continue;
      try { const det = await getJson<any>(`https://${host}/api/apply/v2/jobs/${j.externalId}?domain=${domain}`, 2); j.description = txt(det.job_description); } catch { /* ignore */ }
      fetched++; await sleep(150);
    }
    return done(jobs);
  },
};

const amazon: Adapter = {
  async fetchJobs() {
    const out: any[] = []; let hits = 0;
    for (let off = 0; off < 3000; off += 100) {
      const j = await getJson<{ hits: number; jobs: any[] }>(`https://www.amazon.jobs/en/search.json?result_limit=100&offset=${off}&sort=recent`);
      if (!j.jobs?.length) break;
      hits = j.hits; out.push(...j.jobs);
      await sleep(300);
    }
    return done(out.map((x) => ({
      externalId: String(x.id_icims ?? x.id), title: x.title, location: x.normalized_location ?? x.location, url: `https://www.amazon.jobs${x.job_path}`,
      description: txt([x.description, "Basic qualifications:", x.basic_qualifications, "Preferred qualifications:", x.preferred_qualifications].filter(Boolean).join("<br/>")),
      postedAt: d(x.posted_date),
    })), out.length >= Math.min(hits, 3000));
  },
};

const janestreet: Adapter = {
  async fetchJobs() {
    const j = await getJson<any[]>("https://www.janestreet.com/jobs/main.json");
    return done(j.map((x) => ({
      externalId: String(x.id), title: x.position, location: x.city, url: `https://www.janestreet.com/join-jane-street/position/${x.id}/`,
      description: txt([x.overview, x.responsibilities, x.qualifications].filter(Boolean).join("<br/>")),
    })));
  },
};

// Generic JSON feed: [{id,title,url,location,description,posted_at,deadline}] for gov/campus/India sources.
const feed: Adapter = {
  async fetchJobs(c) {
    const j = await getJson<any[]>(c.config.url!);
    return done(j.map((x) => ({
      externalId: String(x.id ?? x.url), title: x.title, location: x.location, url: x.url,
      description: x.description, postedAt: d(x.posted_at), deadline: d(x.deadline),
    })));
  },
};

// RSS/Atom job feeds (e.g. Zoho Recruit career sites): <item><title/><link/><description/><pubDate/></item>
const rss: Adapter = {
  async fetchJobs(c) {
    const xml = await getText(c.config.url!);
    const tag = (b: string, t: string) => { const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "i").exec(b); return m ? m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, "").trim() : ""; };
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map((m) => m[1]);
    if (!items.length) throw new Error("feed has no items");
    return done(items.map((b) => {
      const link = tag(b, "link"), desc = tag(b, "description"), text = stripHtml(desc);
      const loc = /Location:\s*([^\n]+)/i.exec(text)?.[1]?.replace(/\s+/g, " ").trim();
      return { externalId: tag(b, "guid") || link, title: stripHtml(tag(b, "title")), url: link.replace(/[?&]source=RSS/, ""), location: loc ?? null,
        description: text.slice(0, MAX_DESC), postedAt: d(tag(b, "pubDate").replace(/ IST$/, " +0530")) };
    }).filter((j) => j.title && j.url));
  },
};

const web: Adapter = { fetchJobs: scrapeCareerSite };
const browser: Adapter = { async fetchJobs(c, ctx) { return (await import("../browser")).scrapeWithBrowser(c, ctx); } };


/** Oracle Fusion HCM "Candidate Experience" career sites (Oracle, JPMorgan, Texas Instruments, American Express, KPMG, ...). Public JSON, no key. */
const oraclehcm: Adapter = {
  async fetchJobs(c, ctx) {
    const { host, site } = c.config as { host: string; site: string };
    const base = `https://${host}/hcmRestApi/resources/latest`;
    const out: RawJob[] = []; let total = Infinity;
    for (let offset = 0; offset < Math.min(total, 2000); offset += 24) {
      const j = await getJson<{ items: { TotalJobsCount: number; requisitionList: any[] }[] }>(
        `${base}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=findReqs;siteNumber=${site},facetsList=NONE,limit=24,offset=${offset},sortBy=POSTING_DATES_DESC`);
      const it = j.items?.[0]; total = it?.TotalJobsCount ?? 0;
      const list = it?.requisitionList ?? [];
      if (!list.length) break;
      for (const x of list) out.push({ externalId: String(x.Id), title: x.Title, location: x.PrimaryLocation ?? null, url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${x.Id}`, postedAt: d(x.PostedDate), description: x.ShortDescriptionStr ? stripHtml(String(x.ShortDescriptionStr)).slice(0, MAX_DESC) : null });
    }
    let n = 0; // full text only for jobs we do not have yet, capped per run
    for (const r of out) {
      if (ctx.known.has(r.externalId) || n >= 40) continue;
      try {
        const dj = await getJson<{ items: any[] }>(`${base}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id="${r.externalId}",siteNumber=${site}`);
        const t = dj.items?.[0]; const txt = stripHtml([t?.ExternalDescriptionStr, t?.ExternalQualificationsStr, t?.ExternalResponsibilitiesStr].filter(Boolean).join("\n"));
        if (txt.length > 100) r.description = txt.slice(0, MAX_DESC);
      } catch { /* keep the short text */ }
      n++; await sleep(250);
    }
    return { jobs: out, complete: out.length >= total || out.length >= 2000 ? out.length >= total : false };
  },
};

export const adapters: Record<Ats, Adapter> = { greenhouse, lever, ashby, smartrecruiters, workday, eightfold, amazon, janestreet, feed, web, browser, rss, workable, oraclehcm, remotive, arbeitnow, themuse, adzuna, jooble };

/** Max simultaneous fetches per adapter type (politeness + resource limits). */
export const CONCURRENCY: Record<Ats, number> = {
  greenhouse: 8, lever: 6, ashby: 6, smartrecruiters: 4, workday: 3, eightfold: 1, amazon: 1, janestreet: 1, feed: 2, web: 2, browser: 1, rss: 2, workable: 4, oraclehcm: 2, remotive: 1, arbeitnow: 1, themuse: 1, adzuna: 1, jooble: 1,
};
export type { CompanyRow };
