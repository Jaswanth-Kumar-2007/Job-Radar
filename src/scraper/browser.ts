// Headless-browser scraping (Playwright) for JavaScript-rendered career sites (Google, Meta, Apple...).
import type { Browser, BrowserContext, Page } from "playwright";
import type { CompanyRow, FetchCtx, FetchResult, RawJob } from "./types";
import { sleep, stripHtml, MAX_DESC } from "./http";
import { jobPostings, toRaw } from "./web";

let browserP: Promise<Browser> | null = null;
let ctxP: Promise<BrowserContext> | null = null;

async function context(): Promise<BrowserContext> {
  if (!ctxP) {
    browserP = import("playwright").then((pw) => pw.chromium.launch({ headless: true }));
    ctxP = browserP.then((b) => {
      b.on("disconnected", () => { browserP = null; ctxP = null; }); // crashed? next call relaunches
      return b.newContext({ userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", locale: "en-US" });
    });
  }
  return ctxP;
}
export async function closeBrowser() { try { await (await browserP)?.close(); } catch { /* ignore */ } browserP = ctxP = null; }

async function withPage<T>(fn: (p: Page) => Promise<T>): Promise<T> {
  const p = await (await context()).newPage();
  p.setDefaultTimeout(30_000);
  try { return await fn(p); } finally { await p.close().catch(() => {}); }
}

const clean = (s: string) => s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

async function goto(p: Page, url: string) {
  await p.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await p.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
}

// ---- Google Careers profile -------------------------------------------------
const GOOGLE_ID = /jobs\/results\/(\d+)/;
async function googleList(p: Page, base: string, page: number) {
  await goto(p, base.replace("{page}", String(page)));
  await p.waitForSelector('li a[href*="jobs/results/"]', { timeout: 15_000 }).catch(() => {});
  return p.$$eval("li", (ls) => ls.filter((l) => l.querySelector('a[href*="jobs/results/"]')).map((l) => ({
    text: (l as HTMLElement).innerText, href: (l.querySelector('a[href*="jobs/results/"]') as HTMLAnchorElement).href })));
}
function googleCard(text: string, href: string): RawJob | null {
  const id = GOOGLE_ID.exec(href)?.[1]; if (!id) return null;
  const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
  const locs: string[] = []; let remote = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === "place") { for (let j = i + 1; j < lines.length && !["laptop_windows", "bar_chart", "corporate_fare"].includes(lines[j]); j++) locs.push(lines[j].replace(/^;\s*/, "")); }
    if (lines[i] === "laptop_windows") remote = /remote/i.test(lines[i + 1] ?? "");
  }
  const url = href.split("?")[0];
  return { externalId: id, title: lines[0], url, location: [...new Set(locs)].filter(Boolean).join("; ") || null, remote,
    description: clean(lines.slice(lines.indexOf("Minimum qualifications")).join("\n")) || null };
}
async function googleDetail(p: Page, url: string) {
  await goto(p, url);
  const t = await p.innerText("main").catch(() => "");
  const i = t.indexOf("\nApply\n");
  return clean((i >= 0 ? t.slice(i + 7) : t).replace(/^info_outline\s*X\s*/m, ""));
}

// ---- Generic profile: listing pages -> job links -> JSON-LD or page text ---------
async function genericList(p: Page, c: CompanyRow, pageNo: number): Promise<string[]> {
  const cfg = c.config;
  await goto(p, (cfg.url ?? "").replace("{page}", String(pageNo)).replace("{offset}", String((pageNo - 1) * (cfg.pageSize ?? 10))));
  if (cfg.scroll) for (let i = 0; i < 8; i++) { await p.mouse.wheel(0, 4000); await sleep(700); }
  const pat = new RegExp(cfg.linkPattern ?? "job", "i"), ex = cfg.excludePattern ? new RegExp(cfg.excludePattern, "i") : null;
  const hrefs = await p.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).href));
  return [...new Set(hrefs.filter((h) => pat.test(h) && !(ex && ex.test(h))).map((h) => h.split("#")[0]))];
}
async function genericDetail(p: Page, url: string): Promise<RawJob> {
  await goto(p, url);
  const html = await p.content();
  const ld = jobPostings(html)[0];
  if (ld) return toRaw(ld, url);
  let title = (await p.$eval("h1", (h) => (h as HTMLElement).innerText).catch(() => "")) || (await p.title());
  const text = await p.innerText("main").catch(() => p.innerText("body"));
  title = title.replace(/\s*[-|–—]\s*[^-|–—]*\b(careers?|jobs?)\b[^-|–—]*$/i, "");
  if (!title.trim() || /bad gateway|service unavailable|access denied|not found|error|just a moment|captcha/i.test(title) || text.length < 200) throw new Error("not a job page: " + title.slice(0, 40));
  return { externalId: url, title: title.trim(), url, description: clean(text).slice(0, MAX_DESC) };
}

export async function scrapeWithBrowser(c: CompanyRow, ctx: FetchCtx): Promise<FetchResult> {
  const cfg = c.config, maxJobs = cfg.maxJobs ?? 300, maxPages = cfg.maxPages ?? 15;
  const jobs: RawJob[] = []; let complete = false;
  await withPage(async (p) => {
    if (cfg.profile === "meta") {
      // Meta ships the complete job list in one GraphQL response; capture it instead of scraping the virtualized DOM.
      let all: any[] = [];
      p.on("response", async (r) => {
        if (!r.url().endsWith("/graphql")) return;
        try { const t = await r.text(); if (!t.includes("all_jobs")) return; const x = JSON.parse(t.split("\n")[0]).data?.job_search_with_featured_jobs_v2?.all_jobs; if (x?.length) all = x; } catch { /* not the jobs query */ }
      });
      await p.goto(cfg.url!, { waitUntil: "domcontentloaded", timeout: 45_000 });
      for (let i = 0; i < 30 && !all.length; i++) await sleep(1000);
      for (const x of all.slice(0, maxJobs)) jobs.push({ externalId: String(x.id), title: x.title, location: (x.locations ?? []).join("; ") || null,
        url: `https://www.metacareers.com/profile/job_details/${x.id}`, description: `Teams: ${(x.teams ?? []).join(", ")}` });
      complete = all.length > 0 && jobs.length >= all.length;
      let details = 0;
      for (const j of jobs) {
        if (ctx.known.has(j.externalId) || details >= 40) continue;
        try { const d = await genericDetail(p, j.url); if ((d.description ?? "").length > 300) j.description = d.description; } catch { /* keep teams */ }
        details++; await sleep(1500);
      }
    } else if (cfg.profile === "eightfold") {
      // Eightfold PCSX career sites (Microsoft): call the site's own JSON API from inside the page (needs its session cookies).
      await goto(p, `https://${cfg.host}/careers`);
      const api = (path: string) => p.evaluate(async (u) => { const r = await fetch(u); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }, path);
      let count = Infinity;
      for (let start = 0; start < Math.min(count, maxJobs); start += 10) {
        const j = await api(`/api/pcsx/search?domain=${cfg.domain}&query=&location=&start=${start}&num=10&sort_by=timestamp`);
        count = j.data?.count ?? 0;
        const pos: any[] = j.data?.positions ?? [];
        if (!pos.length) break;
        for (const x of pos) jobs.push({ externalId: String(x.id), title: x.name, location: (x.locations ?? []).join("; ") || null, remote: x.workLocationOption === "remote",
          url: `https://${cfg.host}${x.positionUrl ?? `/careers/job/${x.id}`}`, postedAt: x.postedTs ? new Date(x.postedTs * 1000) : null });
        await sleep(250);
      }
      complete = jobs.length >= count;
      let details = 0;
      for (const j of jobs) {
        if (ctx.known.has(j.externalId) || details >= 80) continue;
        try { const d = await api(`/api/pcsx/position_details?position_id=${j.externalId}&domain=${cfg.domain}&hl=en`); j.description = d.data?.jobDescription ? stripHtml(String(d.data.jobDescription)).slice(0, MAX_DESC) : null; } catch { /* later run */ }
        details++; await sleep(300);
      }
    } else if (cfg.profile === "apple") {
      const seen = new Set<string>();
      for (let page = 1; page <= maxPages && jobs.length < maxJobs; page++) {
        await goto(p, cfg.url!.replace("{page}", String(page)));
        const cards = await p.$$eval("a[href*='/en-us/details/']", (as) => as.filter((a) => !/locationPicker/.test((a as HTMLAnchorElement).href) && !/full role description/i.test((a as HTMLElement).innerText))
          .map((a) => ({ href: (a as HTMLAnchorElement).href, text: ((a.closest("tr,li,.rc-accordion-item") ?? a.parentElement!.parentElement!) as HTMLElement).innerText })));
        const fresh = cards.filter((c) => { const id = /details\/(\d+)/.exec(c.href)?.[1]; return id && !seen.has(id); });
        if (!fresh.length) { complete = false; break; }
        for (const c of fresh) {
          const id = /details\/(\d+)/.exec(c.href)![1]; seen.add(id);
          const lines = c.text.split("\n").map((x) => x.trim()).filter(Boolean);
          const li = lines.indexOf("Location"), dateLine = lines.find((x) => /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/.test(x));
          jobs.push({ externalId: id, title: lines[0], location: li >= 0 ? lines[li + 1] : null, url: c.href.split("?")[0],
            postedAt: dateLine ? new Date(dateLine + " UTC") : null, description: lines[1] ? `Team: ${lines[1]}` : null });
        }
        await sleep(800);
      }
      let details = 0; // Apple rate-limits detail pages (502): fetch few, slowly, and skip failures
      for (const j of jobs) {
        if (ctx.known.has(j.externalId) || details >= 30) continue;
        try { const d = await genericDetail(p, j.url); if ((d.description ?? "").length > 300) j.description = d.description; } catch { /* keep card data */ }
        details++; await sleep(2500);
      }
    } else if (cfg.profile === "google") {
      const seen = new Set<string>();
      for (let page = 1; page <= maxPages && jobs.length < maxJobs; page++) {
        const cards = await googleList(p, cfg.url!, page);
        const fresh = cards.map((x) => googleCard(x.text, x.href)).filter((j): j is RawJob => !!j && !seen.has(j.externalId));
        if (!fresh.length) { complete = true; break; }
        fresh.forEach((j) => { seen.add(j.externalId); jobs.push(j); });
        await sleep(500);
      }
      let details = 0;
      for (const j of jobs) { // fetch full text only for jobs we have not stored yet (cap per run)
        if (ctx.known.has(j.externalId) || details >= 60) continue;
        try { const d = await googleDetail(p, j.url); if (d.length > 200) j.description = d.slice(0, MAX_DESC); } catch { /* keep excerpt */ }
        details++; await sleep(600);
      }
    } else {
      const urls: string[] = [];
      for (let page = 1; page <= maxPages && urls.length < maxJobs; page++) {
        const found = (await genericList(p, c, page)).filter((u) => !urls.includes(u));
        if (!found.length) { complete = true; break; }
        urls.push(...found);
        if (!/\{(page|offset)\}/.test(cfg.url ?? "")) { complete = urls.length < maxJobs; break; }
      }
      let details = 0;
      for (const u of urls.slice(0, maxJobs)) {
        if (ctx.known.has(u)) { jobs.push({ externalId: u, title: "", url: u }); continue; } // placeholder keeps it alive; title untouched below
        if (details >= 60) continue;
        try { jobs.push(await genericDetail(p, u)); details++; } catch { /* skip */ }
        await sleep(600);
      }
    }
  });
  if (!jobs.length) throw new Error("browser scrape found no jobs (selectors/pattern may need updating)");
  return { jobs, complete: complete && cfg.profile !== "apple" && cfg.profile !== "google" };
}
