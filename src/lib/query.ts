import { pool } from "./db";
import { canonicalSkill } from "./skills";

import { logoUrl } from "./logo";
export { logoUrl };

export interface Filters {
  q?: string; company?: string; category?: string; location?: string; source?: string;
  remote?: string; skill?: string; level?: string; hasDeadline?: string; closingWithinDays?: string; postedWithinDays?: string;
  status?: string; sort?: string; page?: number; limit?: number; ids?: string[];
  // v4 (all list-valued filters accept comma-separated values: OR within a filter, AND between filters; skills: must have ALL)
  employment?: string; workMode?: string; region?: string; companyName?: string; salaryMin?: string; salaryCurrency?: string; salaryDisclosed?: string;
  view?: string; excludeSeen?: string; domain?: string; diverse?: string;
}
const list = (v?: string, max = 25) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, max);
const INDIA = "(india|bengaluru|bangalore|hyderabad|pune|chennai|mumbai|navi mumbai|delhi|gurgaon|gurugram|noida|kolkata|ahmedabad|kochi|coimbatore|jaipur|indore|chandigarh|thiruvananthapuram|trivandrum|bhubaneswar|nagpur|vadodara|mysuru|mysore|lucknow)";
export const DOMAINS: Record<string, string> = {
  "ai-ml": "(j.skills && ARRAY['Machine Learning','Deep Learning','NLP','LLMs','PyTorch','TensorFlow','Computer Vision','Generative AI']::text[] OR j.title ~* '(machine learning|\\mml\\M|\\mai\\M|deep learning|\\mllm|data scien|\\mnlp\\M|computer vision|research scientist|applied scientist)')",
  hardware: "(c.categories @> ARRAY['hardware']::text[] OR j.title ~* '(hardware|asic|fpga|vlsi|\\mrtl\\M|embedded|firmware|semiconductor|silicon|physical design|design verification|analog|circuit|chip)')",
  quant: "(c.categories @> ARRAY['hft']::text[] OR j.title ~* '(quant|trader|trading)')",
  data: "(j.title ~* '(data engineer|data analyst|analytics|business intelligence|\\mbi\\M|data scien)')",
  devops: "(j.title ~* '(devops|\\msre\\M|site reliability|platform engineer|cloud|infrastructure|kubernetes)')",
  security: "(j.title ~* '(security|infosec|cyber|penetration|appsec)')",
};
// annualised disclosed salary (currencies are never converted: compare within one currency)
const ANNUAL_MAX = "(j.salary_max * CASE j.salary_period WHEN 'hour' THEN 2080 WHEN 'month' THEN 12 WHEN 'week' THEN 52 WHEN 'day' THEN 260 ELSE 1 END)";
// "newly discovered" = first seen by us in the last 24h AND not part of a company's very first scrape (which would flag its whole backlog as new)
const IS_NEW = "(j.first_seen > now() - interval '24 hours' AND j.first_seen > COALESCE(c.first_scraped_at, '-infinity') + interval '2 hours')";

const SORTS: Record<string, string> = {
  newest: "COALESCE(j.posted_at, j.first_seen) DESC, j.first_seen DESC",
  closing: "(j.deadline IS NULL), j.deadline ASC, COALESCE(j.posted_at, j.first_seen) DESC",
  company: "j.company ASC, COALESCE(j.posted_at, j.first_seen) DESC",
  discovered: "j.first_seen DESC",
  updated: "j.updated_at DESC NULLS LAST",
  salary: `(j.salary_max IS NULL), ${"(j.salary_max * CASE j.salary_period WHEN 'hour' THEN 2080 WHEN 'month' THEN 12 WHEN 'week' THEN 52 WHEN 'day' THEN 260 ELSE 1 END)"} DESC`,
};

export const mapJob = (r: any, withDesc = false) => ({
  id: r.id, title: r.title,
  company: { key: r.company_key, name: r.company, categories: r.categories ?? [], logo: logoUrl(r.website) },
  skills: r.skills ?? [], level: r.level,
  location: r.location, remote: r.remote, url: r.url, source: r.source,
  postedAt: r.posted_at, deadline: r.deadline, deadlineOrigin: r.deadline_origin,
  firstSeen: r.first_seen, lastSeen: r.last_seen, status: r.status,
  discoveredAt: r.first_seen, updatedAt: r.updated_at ?? null, isNew: !!r.is_new,
  employmentType: r.employment_type ?? null, workMode: r.work_mode ?? null,
  salary: r.salary_min != null ? { min: Number(r.salary_min), max: Number(r.salary_max), currency: r.salary_currency, period: r.salary_period, disclosed: true } : null,
  ...(r.source_count != null ? { sourceCount: Number(r.source_count) } : {}),
  ...(withDesc ? { description: r.description, aiSummary: r.ai_summary } : {}),
});

const COLS = "j.id,j.title,j.company,j.company_key,j.location,j.remote,j.url,j.source,j.posted_at,j.deadline,j.deadline_origin,j.first_seen,j.last_seen,j.status,j.skills,j.level,j.updated_at,j.employment_type,j.work_mode,j.salary_min,j.salary_max,j.salary_currency,j.salary_period";

export async function searchJobs(f: Filters) {
  const w: string[] = [], p: unknown[] = [];
  const add = (sql: string, v?: unknown) => { if (v === undefined) w.push(sql); else w.push(sql.replace("?", `$${p.push(v)}`)); };
  add("j.status = ?", f.status === "closed" ? "closed" : "open");
  for (const term of (f.q ?? "").split(/\s+/).filter(Boolean).slice(0, 6))
    add("(j.title || ' ' || j.company || ' ' || coalesce(j.location,'')) ILIKE ?", `%${term.replace(/[%_\\]/g, "\\$&")}%`);
  const cos = list(f.company, 200); if (cos.length) add("j.company_key = ANY(?::text[])", cos);
  if (f.companyName) add("j.company ILIKE ?", `%${f.companyName.replace(/[%_\\]/g, "\\$&")}%`);
  const cats = list(f.category); if (cats.length) add("c.categories && ?::text[]", cats);
  if (f.location) add("j.location ILIKE ?", `%${f.location.replace(/[%_\\]/g, "\\$&")}%`);
  if (f.region === "india") add(`j.location ~* '\\m${INDIA}\\M'`);
  else if (f.region === "international") add(`(j.location IS NULL OR j.location !~* '\\m${INDIA}\\M')`);
  const doms = list(f.domain).filter((d) => DOMAINS[d]); if (doms.length) add(`(${doms.map((d) => DOMAINS[d]).join(" OR ")})`);
  const srcs = list(f.source); if (srcs.length) add("j.source = ANY(?::text[])", srcs);
  if (f.remote === "1" || f.remote === "true") add("j.remote");
  const emp = list(f.employment); if (emp.length) add("j.employment_type = ANY(?::text[])", emp);
  const wm = list(f.workMode); if (wm.length) add("j.work_mode = ANY(?::text[])", wm);
  if (f.hasDeadline === "1" || f.hasDeadline === "true") add("j.deadline IS NOT NULL");
  if (Number(f.closingWithinDays) > 0) add("j.deadline BETWEEN now() AND now() + (?::int * interval '1 day')", Number(f.closingWithinDays));
  if (Number(f.postedWithinDays) > 0) add("COALESCE(j.posted_at, j.first_seen) >= now() - (?::int * interval '1 day')", Number(f.postedWithinDays));
  const sks = list(f.skill).map((x) => canonicalSkill(x) ?? x); if (sks.length) add("j.skills @> ?::text[]", sks);
  const lv = list(f.level); if (lv.length) add("j.level = ANY(?::text[])", lv);
  if (f.salaryDisclosed === "1" || Number(f.salaryMin) > 0) add("j.salary_max IS NOT NULL");
  if (f.salaryCurrency) add("j.salary_currency = ?", f.salaryCurrency.toUpperCase());
  if (Number(f.salaryMin) > 0) add(`${ANNUAL_MAX} >= ?`, Number(f.salaryMin));
  if (f.ids?.length) add("j.id = ANY(?::text[])", f.ids);
  // discovery views (quick tabs)
  const view = f.view ?? "";
  let sort = f.sort ?? "newest";
  if (view === "new") { add(IS_NEW); sort = f.sort ?? "discovered"; }
  else if (view === "posted24") add("j.posted_at >= now() - interval '24 hours'");
  else if (view === "posted7") add("j.posted_at >= now() - interval '7 days'");
  else if (view === "updated") { add("j.updated_at >= now() - interval '7 days' AND j.updated_at > j.first_seen + interval '1 hour'"); sort = f.sort ?? "updated"; }
  else if (view === "internships") { add("j.employment_type = 'internship'"); }
  else if (view === "closing") { add("j.deadline BETWEEN now() AND now() + interval '7 days'"); sort = f.sort ?? "closing"; }

  const limit = Math.min(Math.max(f.limit ?? 30, 1), 100), page = Math.max(f.page ?? 1, 1), off = (page - 1) * limit;
  const where = w.join(" AND ");
  const from = `FROM jobs j JOIN companies c ON c.key = j.company_key WHERE ${where}`;
  // Default feed: round-robin across companies (3 jobs per company per round) so one company that publishes
  // hundreds of jobs at once (Meta, D. E. Shaw...) cannot fill the whole first page.
  const diverse = sort === "newest" && !f.ids?.length && cos.length !== 1 && f.diverse !== "0";
  const rowsSql = diverse
    ? `SELECT t.*, (SELECT count(*)+1 FROM job_sources js WHERE js.job_id=t.id) AS source_count FROM (
         SELECT ${COLS}, ${IS_NEW} AS is_new, c.categories, c.website,
                row_number() OVER (PARTITION BY j.company_key ORDER BY COALESCE(j.posted_at, j.first_seen) DESC, j.first_seen DESC) AS rn ${from}) t
       ORDER BY ceil(t.rn / 3.0), COALESCE(t.posted_at, t.first_seen) DESC LIMIT ${limit} OFFSET ${off}`
    : `SELECT ${COLS}, ${IS_NEW} AS is_new, (SELECT count(*)+1 FROM job_sources js WHERE js.job_id=j.id) AS source_count, c.categories, c.website ${from} ORDER BY ${SORTS[sort] ?? SORTS.newest} LIMIT ${limit} OFFSET ${off}`;
  const [rows, count] = await Promise.all([
    pool.query(rowsSql, p),
    pool.query(`SELECT count(*)::int n ${from}`, p),
  ]);
  const total = count.rows[0].n as number;
  return { data: rows.rows.map((r) => mapJob(r)), meta: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function getJob(id: string) {
  const r = await pool.query(`SELECT j.*, c.categories, c.website FROM jobs j JOIN companies c ON c.key=j.company_key WHERE j.id=$1`, [id]);
  if (!r.rows[0]) return null;
  const src = await pool.query(`SELECT source, url FROM job_sources WHERE job_id=$1 ORDER BY first_seen`, [id]);
  return { ...mapJob(r.rows[0], true), sources: src.rows };
}

const mapCompany = (r: any) => ({
  key: r.key, name: r.name, categories: r.categories, website: r.website, description: r.description,
  descriptionSource: r.description_source, logo: logoUrl(r.website), source: r.ats, openJobs: r.open_jobs ?? r.job_count, lastUpdated: r.last_success,
});

export async function listCompanies(f: { q?: string; category?: string; page?: number; limit?: number }) {
  const w = ["c.enabled", "NOT (c.categories @> ARRAY['aggregator']::text[])"], p: unknown[] = [];
  if (!f.q) w.push("c.job_count > 0"); // the browse list hides empty boards; searching by name finds every tracked company
  if (f.q) { p.push(`%${f.q.replace(/[%_\\]/g, "\\$&")}%`); w.push(`c.name ILIKE $${p.length}`); }
  if (f.category) { p.push(f.category); w.push(`c.categories @> ARRAY[$${p.length}]::text[]`); }
  const limit = Math.min(Math.max(f.limit ?? 48, 1), 200), page = Math.max(f.page ?? 1, 1);
  const [rows, count] = await Promise.all([
    pool.query(`SELECT c.* FROM companies c WHERE ${w.join(" AND ")} ORDER BY (c.categories && ARRAY['maang','hft']) DESC, c.job_count DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, p),
    pool.query(`SELECT count(*)::int n FROM companies c WHERE ${w.join(" AND ")}`, p),
  ]);
  const total = count.rows[0].n as number;
  return { data: rows.rows.map(mapCompany), meta: { total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) } };
}

export async function getCompany(key: string) {
  const r = await pool.query(`SELECT c.*, (SELECT count(*)::int FROM jobs j WHERE j.company_key=c.key AND j.status='open') open_jobs FROM companies c WHERE c.key=$1`, [key]);
  if (!r.rows[0]) return null;
  const [locs, depts, skills, titles] = await Promise.all([
    pool.query(`SELECT location, count(*)::int n FROM jobs WHERE company_key=$1 AND status='open' AND location IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 6`, [key]),
    pool.query(`SELECT count(*) FILTER (WHERE remote)::int remote, count(*) FILTER (WHERE deadline IS NOT NULL)::int with_deadline FROM jobs WHERE company_key=$1 AND status='open'`, [key]),
    pool.query(`SELECT s, count(*)::int n FROM jobs, unnest(skills) s WHERE company_key=$1 AND status='open' GROUP BY s ORDER BY n DESC LIMIT 10`, [key]),
    pool.query(`SELECT title FROM jobs WHERE company_key=$1 AND status='open' ORDER BY COALESCE(posted_at, first_seen) DESC LIMIT 3`, [key]),
  ]);
  return { ...mapCompany(r.rows[0]), topLocations: locs.rows, topSkills: skills.rows.map((x) => x.s), sampleTitles: titles.rows.map((x) => x.title), remoteJobs: depts.rows[0].remote, jobsWithDeadline: depts.rows[0].with_deadline };
}

export async function getStats() {
  const r = await pool.query(`SELECT
    (SELECT count(*)::int FROM jobs WHERE status='open') open_jobs,
    (SELECT count(DISTINCT company_key)::int FROM jobs WHERE status='open') companies,
    (SELECT count(*)::int FROM jobs WHERE status='open' AND deadline IS NOT NULL) with_deadline,
    (SELECT count(*)::int FROM jobs WHERE status='open' AND posted_at > now() - interval '24 hours') new_24h,
    (SELECT max(last_success) FROM companies) last_update`);
  const x = r.rows[0];
  // Scan rotation for the banner: where we are in the 4-week plan and how many tracked companies are covered this round (no categories, no errors).
  let scan = null;
  try {
    const { currentPlan } = await import("./scanPlan");
    const plan = await currentPlan();
    const c = (await pool.query(`SELECT count(*)::int tracked, count(*) FILTER (WHERE last_success >= $1)::int scanned FROM companies WHERE enabled AND NOT (categories @> ARRAY['aggregator']::text[])`, [plan.coverStart])).rows[0];
    scan = { week: plan.weekInCycle, of: 4, pass: plan.kind, tracked: c.tracked, scanned: c.scanned, nextRound: plan.nextWeekStart };
  } catch { /* banner is optional */ }
  return { openJobs: x.open_jobs, companies: x.companies, jobsWithDeadline: x.with_deadline, newLast24h: x.new_24h, lastUpdate: x.last_update, scan };
}

/** Operational view: what is failing, quarantined, or stale. */
export async function getStatus() {
  const [sum, bad, hb] = await Promise.all([
    pool.query(`SELECT count(*)::int total,
        count(*) FILTER (WHERE quarantined)::int quarantined,
        count(*) FILTER (WHERE NOT quarantined AND consecutive_failures > 0)::int retrying,
        count(*) FILTER (WHERE last_success IS NOT NULL AND consecutive_failures = 0)::int healthy,
        count(*) FILTER (WHERE last_success IS NULL AND last_attempt IS NULL)::int pending,
        count(*) FILTER (WHERE scan_force AND enabled)::int due FROM companies WHERE enabled`),
    pool.query(`SELECT key,name,ats,consecutive_failures,quarantined,last_error,last_attempt,last_success,next_attempt
                FROM companies WHERE enabled AND (consecutive_failures > 0 OR last_error IS NOT NULL) ORDER BY quarantined, consecutive_failures DESC, name LIMIT 200`),
    pool.query(`SELECT k, updated_at FROM meta WHERE k IN ('worker_heartbeat','last_cron_run')`),
  ]);
  const at = (k: string) => { const r = hb.rows.find((x) => x.k === k); return r ? new Date(r.updated_at) : null; };
  const live = at("worker_heartbeat"), cron = at("last_cron_run");
  const beat = [live, cron].filter(Boolean).sort((a, b) => +b! - +a!)[0] ?? null;
  // alive = a scraper is working right now (a beat in the last 3 min). healthy = alive, or a scheduled run finished within 8.5 days
  // (the scraper runs about once a week, and a failed run is retried after 12 hours).
  const alive = !!live && Date.now() - +live < 3 * 60_000;
  const healthy = alive || (!!cron && Date.now() - +cron < 204 * 3600_000);
  return { summary: sum.rows[0], problems: bad.rows, worker: { lastHeartbeat: beat, lastRun: cron, alive, healthy } };
}

export async function getSkillFacets() {
  const r = await pool.query(`SELECT s AS name, count(*)::int n FROM jobs, unnest(skills) s WHERE status='open' GROUP BY s ORDER BY n DESC LIMIT 80`);
  return r.rows;
}
