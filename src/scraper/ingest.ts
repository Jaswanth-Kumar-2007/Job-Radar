import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { pool, setMeta, withRetry } from "../lib/db";
import { runRetention } from "../lib/retention";
import { intakeBlocked, storage } from "../lib/storage";
import { adapters, CONCURRENCY } from "./adapters";
import { extractDeadline } from "./deadline";
import { detectLevel, extractSkills } from "../lib/skills";
import { contentHash, dedupeKey, detectEmployment, detectWorkMode, extractSalary, normUrl } from "../lib/classify";
import { HttpError, RateLimitError, isOffline, sleep } from "./http";
import { AGGREGATORS, type Ats, type CompanyDef, type CompanyRow, type RawJob } from "./types";

// ---- schedule policy ----------------------------------------------------------
import { currentPlan, type ScanPlan } from "../lib/scanPlan";
export const REFRESH_MIN = Number(process.env.REFRESH_MINUTES ?? 60);      // healthy companies: due again after this many minutes
export const FAST_RETRY_MIN = Number(process.env.RETRY_MINUTES ?? 5);        // first failures: retry in 5 min
const FAST_RETRIES = 3;                                                      // then exponential backoff...
const MAX_BACKOFF_MIN = Number(process.env.MAX_BACKOFF_MINUTES ?? 24 * 60);   // ...capped at a day (a week on the weekly GitHub schedule)
const QUARANTINE_AFTER = 10;                                                 // consecutive failures -> set aside
const DEAD_SLUG_RETRY_MIN = 7 * 24 * 60;                                     // 404 boards re-checked weekly
const LEASE_MIN = 15;                                                        // claimed work is re-queued if a worker dies

const log = (m: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

/** Keep storage small: descriptions are capped (full text lives on the source page, which every job links to). */
const DESC_MAX = Number(process.env.DESC_MAX ?? 1200); // free Postgres tiers are small; the full text is one click away on the employer site
export function capDesc(d?: string | null): string | null {
  if (!d) return null;
  if (d.length <= DESC_MAX) return d;
  const cut = d.slice(0, DESC_MAX), nl = cut.lastIndexOf("\n");
  return (nl > DESC_MAX * 0.6 ? cut.slice(0, nl) : cut).trimEnd() + "\n\n…";
}

// ---- company sync (data/*.json + categories + descriptions -> DB) --------------
const dataDir = path.resolve(process.cwd(), "data");
const readJson = <T>(f: string, fallback: T): T => { try { return JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")); } catch { return fallback; } };

/** "ats:slug" ids listed under "## First category" in companies.md (the source of truth for priority). */
/** "ats:slug" -> reason, for lines in companies.md marked `[not possible: reason]` (any category). */
export function notPossible(): Map<string, string> {
  let text = "";
  try { text = fs.readFileSync(path.join(dataDir, "..", "companies.md"), "utf8"); } catch { return new Map(); }
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) { const id = /`([a-z0-9_]+:[^`]+)`/i.exec(line)?.[1], why = /\[not possible:\s*([^\]]+)\]/i.exec(line)?.[1]; if (id && why) out.set(id, why.trim()); }
  return out;
}

export function firstCategory(): Set<string> {
  let text = "";
  try { text = fs.readFileSync(path.join(dataDir, "..", "companies.md"), "utf8"); } catch { return new Set(); }
  const out = new Set<string>(); let on = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s/.test(line)) on = /^##\s+first category/i.test(line);
    else if (on) { const m = /`([a-z0-9_]+:[^`]+)`/i.exec(line); if (m) out.add(m[1]); }
  }
  return out;
}

export async function syncCompanies() {
  const defs: CompanyDef[] = [...readJson<CompanyDef[]>("companies.json", []), ...readJson<CompanyDef[]>("curated.json", []), ...readJson<CompanyDef[]>("discovered.json", []), ...readJson<CompanyDef[]>("listed.json", [])];
  const first = firstCategory(), blocked = notPossible();
  const cats = readJson<Record<string, string[]>>("categories.json", {});
  const descs = readJson<Record<string, string>>("descriptions.json", {});
  const catOf = new Map<string, Set<string>>();
  for (const [cat, slugs] of Object.entries(cats)) for (const s of slugs) { const k = s.toLowerCase(); (catOf.get(k) ?? catOf.set(k, new Set()).get(k)!).add(cat); }

  // Skip when nothing changed since the last sync (an hourly run would otherwise do ~2000 sequential upserts over the network).
  // The fingerprint covers the definition files and which env-gated sources are currently enabled.
  const sig = createHash("sha1").update(JSON.stringify([defs, cats, descs, [...first], [...blocked], defs.map((d) => !!(d.requiresEnv && process.env[d.requiresEnv]))])).digest("hex");
  const prev = (await pool.query(`SELECT v FROM meta WHERE k='companies_sync_sig'`)).rows[0]?.v;
  if (prev === sig && !process.env.FORCE_COMPANY_SYNC) { log(`companies unchanged (${defs.length} defined), sync skipped`); return; }

  const have = new Map<string, string>(); // "ats:slug" -> key
  const taken = new Set<string>();
  for (const r of (await pool.query("SELECT key, ats, slug FROM companies")).rows) { have.set(`${r.ats}:${r.slug}`, r.key); taken.add(r.key); }
  let added = 0;
  for (const def of defs) {
    const id = `${def.ats}:${def.slug}`;
    let key = have.get(id);
    if (!key) { key = taken.has(def.slug.toLowerCase()) ? `${def.slug}-${def.ats}`.toLowerCase() : def.slug.toLowerCase(); have.set(id, key); taken.add(key); added++; }
    const { name, slug, ats, categories, website, description, ...config } = def;
    const merged = new Set([...(categories ?? []), ...(catOf.get(slug.toLowerCase()) ?? []), ...(catOf.get(name.toLowerCase()) ?? [])]);
    const desc = description ?? descs[slug.toLowerCase()] ?? descs[name.toLowerCase()] ?? null;
    await pool.query(
      `INSERT INTO companies (key,name,slug,ats,categories,config,website,description,description_source,enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (ats,slug) DO UPDATE SET enabled=CASE WHEN EXCLUDED.config ? 'requiresEnv' THEN EXCLUDED.enabled ELSE companies.enabled END, name=EXCLUDED.name, categories=EXCLUDED.categories, config=EXCLUDED.config,
         website=COALESCE(EXCLUDED.website, companies.website),
         description=COALESCE(EXCLUDED.description, companies.description),
         description_source=CASE WHEN EXCLUDED.description IS NOT NULL THEN 'curated' ELSE companies.description_source END`,
      [key, name, slug, ats, [...merged], config, website ?? null, desc, desc ? "curated" : null, !(config.requiresEnv && !process.env[config.requiresEnv])]);
  }
  // Priority (hidden from users): companies.md "First category" = 1, everything else = 2.
  await pool.query(`UPDATE companies SET tier = CASE WHEN ats || ':' || slug = ANY($1::text[]) THEN 1 ELSE 2 END`, [[...first]]);
  await pool.query(`UPDATE companies SET not_possible = NULL WHERE not_possible IS NOT NULL`);
  for (const [id, why] of blocked) await pool.query(`UPDATE companies SET not_possible = $2 WHERE ats || ':' || slug = $1`, [id, why]);
  await setMeta("companies_sync_sig", sig);
  log(`companies synced: ${defs.length} defined, ${added} new`);
}

const VENDOR = /(greenhouse\.io|lever\.co|ashbyhq\.com|myworkdayjobs\.com|smartrecruiters\.com|workable\.com|icims\.com|taleo\.net|bamboohr\.com|recruitee\.com|breezy\.hr|jobvite\.com|applytojob\.com|teamtailor\.com|paylocity\.com|dayforcehcm\.com|ultipro\.com|oraclecloud\.com|successfactors\.(com|eu)|eightfold\.ai|jobgether\.com|linkedin\.com|indeed\.com|myworkdaysite\.com|ripplingats\.com|rippling\.com|pinpointhq\.com|comeet\.co|personio\.(de|com)|join\.com|gem\.com|metacareers\.com)$/i;
/** Company's own site from a job URL (strips jobs./careers. prefixes; ignores ATS vendor hosts). */
export function companySite(url: string): string | null {
  try {
    const h = new URL(url).hostname.toLowerCase().replace(/^(www|jobs|job|careers|career|apply|boards|hire|work|talent|join|recruiting|opportunities)\./, "");
    return VENDOR.test(h) || !h.includes(".") ? null : `https://${h}`;
  } catch { return null; }
}
const safeId = (x: string) => (/^[A-Za-z0-9._-]{1,80}$/.test(x) ? x : "h" + createHash("md5").update(x).digest("hex").slice(0, 20));

// ---- one company --------------------------------------------------------------
async function knownIds(c: CompanyRow): Promise<Set<string>> {
  const r = await pool.query(`SELECT external_id FROM jobs WHERE company_key=$1 AND length(coalesce(description,'')) >= 600`, [c.key]);
  return new Set(r.rows.map((x) => x.external_id as string));
}

async function ingestCompany(c: CompanyRow) {
  const started = new Date();
  const known = await knownIds(c);
  const res = await adapters[c.ats].fetchJobs(c, { known });
  if ((AGGREGATORS as readonly string[]).includes(c.ats)) return ingestAggregator(c, res.jobs, started);
  const jobs = res.jobs.filter((j) => j.url && (j.title || known.has(j.externalId)));

  // Safety: a board that suddenly returns nothing is more likely broken than empty - don't wipe its jobs.
  if (!jobs.length && c.job_count >= 5) throw new Error(`empty result for a board that had ${c.job_count} jobs (treated as a failure)`);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Openings of this company that came from a *different* source: the same job seen twice is linked, not duplicated.
    const other = (await client.query(`SELECT id, source, dedupe_key, url FROM jobs WHERE company_key=$1 AND status='open' AND source<>$2`, [c.key, c.ats])).rows as { id: string; source: string; dedupe_key: string | null; url: string }[];
    const isAgg = (src: string) => (AGGREGATORS as readonly string[]).includes(src);
    const byKey = new Map(other.filter((o) => o.dedupe_key).map((o) => [o.dedupe_key!, o])), byUrl = new Map(other.map((o) => [normUrl(o.url), o]));
    const gone = new Set((await client.query(`SELECT id FROM job_expiry WHERE company_key=$1`, [c.key])).rows.map((r) => r.id as string)); // removed by the max-age rule: do not bring back
    for (const j of jobs) {
      const id = `${c.ats}:${c.slug}:${safeId(j.externalId)}`;
      if (gone.has(id)) continue;
      if (!j.title) { await client.query(`UPDATE jobs SET last_seen=now(), status='open' WHERE id=$1`, [id]); continue; }
      let deadline = j.deadline ?? null, origin: string | null = deadline ? "api" : null;
      if (!deadline) { deadline = extractDeadline(j.description); if (deadline) origin = "description"; }
      if (deadline && +new Date(deadline) < Date.now()) { await client.query(`UPDATE jobs SET status='closed' WHERE id=$1 AND status<>'closed'`, [id]); continue; } // deadline already passed: never store/show it
      const skills = extractSkills(`${j.title}\n${j.description ?? ""}`);
      const dk = dedupeKey(c.key, j.title, j.location);
      const dup = byUrl.get(normUrl(j.url)) ?? byKey.get(dk);
      if (dup && !isAgg(dup.source)) {
        await client.query(`INSERT INTO job_sources (job_id,source,url,external_id) VALUES ($1,$2,$3,$4)
          ON CONFLICT (job_id,source,url) DO UPDATE SET last_seen=now()`, [dup.id, c.ats, j.url, j.externalId]);
        await client.query(`UPDATE jobs SET last_seen=now() WHERE id=$1`, [dup.id]);
        continue;
      }
      const remote = !!j.remote || /remote/i.test(j.location ?? "");
      const sal = j.salary ?? extractSalary(j.description);
      await client.query(
        `INSERT INTO jobs (id,external_id,source,company,company_key,title,location,remote,url,description,posted_at,deadline,deadline_origin,skills,level,last_seen,status,
           employment_type,work_mode,salary_min,salary_max,salary_currency,salary_period,content_hash,dedupe_key)
         VALUES ($1,$13,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$14,$15,now(),'open',$16,$17,$18,$19,$20,$21,$22,$23)
         ON CONFLICT (id) DO UPDATE SET external_id=EXCLUDED.external_id, title=EXCLUDED.title, location=COALESCE(EXCLUDED.location, jobs.location), remote=EXCLUDED.remote OR jobs.remote,
           url=EXCLUDED.url,
           description=CASE WHEN length(coalesce(EXCLUDED.description,'')) >= length(coalesce(jobs.description,'')) THEN EXCLUDED.description ELSE jobs.description END,
           posted_at=COALESCE(EXCLUDED.posted_at, jobs.posted_at),
           deadline=COALESCE(EXCLUDED.deadline, jobs.deadline), deadline_origin=COALESCE(EXCLUDED.deadline_origin, jobs.deadline_origin),
           skills=CASE WHEN cardinality(EXCLUDED.skills) >= cardinality(jobs.skills) THEN EXCLUDED.skills ELSE jobs.skills END, level=EXCLUDED.level,
           employment_type=EXCLUDED.employment_type, work_mode=EXCLUDED.work_mode,
           salary_min=COALESCE(EXCLUDED.salary_min, jobs.salary_min), salary_max=COALESCE(EXCLUDED.salary_max, jobs.salary_max),
           salary_currency=COALESCE(EXCLUDED.salary_currency, jobs.salary_currency), salary_period=COALESCE(EXCLUDED.salary_period, jobs.salary_period),
           updated_at=CASE WHEN jobs.content_hash IS NOT NULL AND jobs.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN now() ELSE jobs.updated_at END,
           content_hash=EXCLUDED.content_hash, dedupe_key=EXCLUDED.dedupe_key,
           last_seen=now(), status='open'`,
        [id, c.ats, c.name, c.key, j.title, j.location ?? null, remote, j.url,
         capDesc(j.description), j.postedAt ?? null, deadline, origin, j.externalId, skills, detectLevel(j.title, j.description),
         detectEmployment(j.title, j.description), detectWorkMode(j.title, j.location, j.description, remote),
         sal?.min ?? null, sal?.max ?? null, sal?.currency ?? null, sal?.period ?? null, contentHash(j.title, j.location, deadline), dk]);
      if (dup && isAgg(dup.source)) { // the company's own posting becomes canonical; the aggregator listing is kept as an extra source
        await client.query(`INSERT INTO job_sources (job_id,source,url,external_id) SELECT $1, source, url, external_id FROM jobs WHERE id=$2 ON CONFLICT DO NOTHING`, [id, dup.id]);
        await client.query(`DELETE FROM jobs WHERE id=$1 AND source=$2`, [dup.id, dup.source]);
        byKey.delete(dk);
      }
    }
    if (res.complete) await client.query(`UPDATE jobs SET status='closed' WHERE company_key=$1 AND status='open' AND last_seen < $2`, [c.key, started]);
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
  const open = (await pool.query(`SELECT count(*)::int n FROM jobs WHERE company_key=$1 AND status='open'`, [c.key])).rows[0].n;
  const site = jobs.map((j) => companySite(j.url)).find(Boolean);
  if (site) await pool.query(`UPDATE companies SET website=$2 WHERE key=$1 AND website IS NULL`, [c.key, site]);
  return { seen: jobs.length, open };
}

const normName = (n: string) => n.toLowerCase().replace(/&/g, "and").replace(/\b(inc|llc|ltd|limited|gmbh|corp|corporation|pvt|private|co|company|plc|ag)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
const companyCache = new Map<string, { key: string; name: string }>();
/** Map an employer name from an aggregator to our company row (creating a non-scheduled one if we don't track it). */
async function resolveCompany(name: string) {
  const n = normName(name);
  if (!n) return null;
  const hit = companyCache.get(n);
  if (hit) return hit;
  const r = await pool.query(`SELECT key, name FROM companies WHERE key=$1 OR regexp_replace(lower(name), '[^a-z0-9]', '', 'g')=$1 ORDER BY (ats NOT IN ('remotive','arbeitnow','themuse','adzuna','jooble')) DESC, job_count DESC LIMIT 1`, [n]);
  let row = r.rows[0] as { key: string; name: string } | undefined;
  if (!row) {
    const key = `agg-${n}`.slice(0, 60);
    await pool.query(`INSERT INTO companies (key,name,slug,ats,categories,enabled,first_scraped_at) VALUES ($1,$2,$3,'aggregated','{}',false,now()) ON CONFLICT (key) DO NOTHING`, [key, name.slice(0, 120), key]);
    row = { key, name: name.slice(0, 120) };
  }
  companyCache.set(n, row);
  return row;
}

async function ingestAggregator(c: CompanyRow, jobs: RawJob[], started: Date) {
  let seen = 0;
  const goneCache = new Map<string, Set<string>>();
  const goneIds = async (client: { query: (q: string, a: unknown[]) => Promise<{ rows: { id: string }[] }> }, key: string) => {
    let s = goneCache.get(key); if (!s) { s = new Set((await client.query(`SELECT id FROM job_expiry WHERE company_key=$1`, [key])).rows.map((r) => r.id)); goneCache.set(key, s); } return s;
  };
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const j of jobs) {
      if (!j.title || !j.url || !j.company) continue;
      const co = await resolveCompany(j.company);
      if (!co) continue;
      seen++;
      const dk = dedupeKey(co.key, j.title, j.location);
      const dup = (await client.query(`SELECT id FROM jobs WHERE company_key=$1 AND dedupe_key=$2 AND status='open' AND source<>$3 LIMIT 1`, [co.key, dk, c.ats])).rows[0];
      if (dup) { // already known from the company's own site or another source: link, don't duplicate
        await client.query(`INSERT INTO job_sources (job_id,source,url,external_id) VALUES ($1,$2,$3,$4) ON CONFLICT (job_id,source,url) DO UPDATE SET last_seen=now()`, [dup.id, c.ats, j.url, j.externalId]);
        await client.query(`UPDATE jobs SET last_seen=now() WHERE id=$1`, [dup.id]);
        continue;
      }
      const id = `${c.ats}:${safeId(j.externalId)}`;
      if ((await goneIds(client, co.key)).has(id)) continue;
      let deadline: Date | null = null, origin: string | null = null;
      deadline = extractDeadline(j.description); if (deadline) origin = "description";
      if (deadline && +new Date(deadline) < Date.now()) continue; // deadline already passed
      const sal = j.salary ?? extractSalary(j.description);
      const remote = !!j.remote || /remote/i.test(j.location ?? "");
      await client.query(
        `INSERT INTO jobs (id,external_id,source,company,company_key,title,location,remote,url,description,posted_at,deadline,deadline_origin,skills,level,last_seen,status,
           employment_type,work_mode,salary_min,salary_max,salary_currency,salary_period,content_hash,dedupe_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now(),'open',$16,$17,$18,$19,$20,$21,$22,$23)
         ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, location=COALESCE(EXCLUDED.location, jobs.location), url=EXCLUDED.url,
           description=COALESCE(EXCLUDED.description, jobs.description), posted_at=COALESCE(EXCLUDED.posted_at, jobs.posted_at),
           deadline=COALESCE(EXCLUDED.deadline, jobs.deadline), salary_min=COALESCE(EXCLUDED.salary_min, jobs.salary_min), salary_max=COALESCE(EXCLUDED.salary_max, jobs.salary_max),
           salary_currency=COALESCE(EXCLUDED.salary_currency, jobs.salary_currency), salary_period=COALESCE(EXCLUDED.salary_period, jobs.salary_period),
           updated_at=CASE WHEN jobs.content_hash IS NOT NULL AND jobs.content_hash IS DISTINCT FROM EXCLUDED.content_hash THEN now() ELSE jobs.updated_at END,
           content_hash=EXCLUDED.content_hash, last_seen=now(), status='open'`,
        [id, j.externalId, c.ats, co.name, co.key, j.title, j.location ?? null, remote, j.url, capDesc(j.description), j.postedAt ?? null, deadline, origin,
         extractSkills(`${j.title}\n${j.description ?? ""}`), detectLevel(j.title, j.description), detectEmployment(j.title, j.description), detectWorkMode(j.title, j.location, j.description, remote),
         sal?.min ?? null, sal?.max ?? null, sal?.currency ?? null, sal?.period ?? null, contentHash(j.title, j.location, deadline), dk]);
    }
    await client.query("COMMIT");
  } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; } finally { client.release(); }
  void started;
  const open = (await pool.query(`SELECT count(*)::int n FROM jobs WHERE source=$1 AND status='open'`, [c.ats])).rows[0].n;
  return { seen, open };
}

async function recordSuccess(c: CompanyRow, open: number) {
  await pool.query(
    `UPDATE companies SET consecutive_failures=0, last_error=NULL, quarantined=false, last_success=now(), first_scraped_at=COALESCE(first_scraped_at, now()), last_attempt=now(), scan_force=false,
       next_attempt=now() + ($2 || ' minutes')::interval, job_count=$3 WHERE key=$1`, [c.key, String(Number(c.config?.refreshMinutes) || 0), open]);
}

async function recordFailure(c: CompanyRow, e: unknown) {
  const msg = ((e as Error)?.message ?? String(e)).slice(0, 300);
  if (e instanceof RateLimitError) { // the API asked us to slow down: wait, don't penalise the company
    const mins = Math.max(10, Math.ceil(e.retryAfterMs / 60_000) + 2);
    await pool.query(`UPDATE companies SET last_error=$2, next_attempt=now() + ($3 || ' minutes')::interval WHERE key=$1`, [c.key, msg, String(mins)]); // last_attempt untouched: it is tried again later in this run
    return "rate-limited";
  }
  if (await isOffline()) { // our network is down, not the company's fault: don't penalize, retry soon
    await pool.query(`UPDATE companies SET next_attempt=now() + interval '2 minutes', last_error='offline: no internet connection' WHERE key=$1`, [c.key]);
    return "offline";
  }
  const dead = e instanceof HttpError && e.fatal;
  const f = c.consecutive_failures + 1;
  // Companies on the weekly plan are not retried in the same week (the next pass puts them first). Live feeds (own refreshMinutes) keep the old back-off.
  const weekly = !c.config?.refreshMinutes;
  const delay = weekly ? 0 : dead ? DEAD_SLUG_RETRY_MIN : f <= FAST_RETRIES ? FAST_RETRY_MIN : Math.min(FAST_RETRY_MIN * 2 ** (f - FAST_RETRIES), MAX_BACKOFF_MIN);
  const quarantine = dead || f >= QUARANTINE_AFTER;
  await pool.query(
    `UPDATE companies SET consecutive_failures=$2, last_error=$3, last_attempt=now(), quarantined=$4, scan_force=false,
       next_attempt=now() + ($5 || ' minutes')::interval WHERE key=$1`, [c.key, f, msg, quarantine, String(delay)]);
  return quarantine ? "quarantined" : "retry";
}

// ---- work loop -------------------------------------------------------------------
class Semaphore {
  private q: (() => void)[] = []; private n = 0;
  constructor(private max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.n >= this.max) await new Promise<void>((r) => this.q.push(r));
    this.n++;
    try { return await fn(); } finally { this.n--; this.q.shift()?.(); }
  }
}
const sems = Object.fromEntries((Object.keys(CONCURRENCY) as Ats[]).map((a) => [a, new Semaphore(CONCURRENCY[a])])) as Record<Ats, Semaphore>;

/** Atomically claim due companies (lease them) so several workers can run safely and a crashed worker's jobs come back. */
/** Splits the work between parallel scraper jobs (each GitHub job has its own IP address, which matters for rate limits).
 *  ONLY_ATS="workday", SKIP_ATS="workday,browser", SHARD="0/2" (half of the companies by a stable hash of their key). All optional. */
export function scope(): { sql: string; args: unknown[] } {
  const list = (v?: string) => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const only = list(process.env.ONLY_ATS), skip = list(process.env.SKIP_ATS), args: unknown[] = [];
  let sql = "";
  const next = () => args.length + 3; // $1 = limit, $2 = lease minutes
  if (only.length) { sql += ` AND ats = ANY($${next()}::text[])`; args.push(only); }
  if (skip.length) { sql += ` AND NOT (ats = ANY($${next()}::text[]))`; args.push(skip); }
  const m = /^(\d+)\/(\d+)$/.exec(process.env.SHARD ?? "");
  if (m && Number(m[2]) > 1) { sql += ` AND abs(hashtext(key)) % $${next()}::int = $${next() + 1}::int`; args.push(Number(m[2]), Number(m[1])); }
  return { sql, args };
}

let planCache: { at: number; plan: ScanPlan } | null = null;
async function planNow(): Promise<ScanPlan> {
  if (!planCache || Date.now() - planCache.at > 60_000) planCache = { at: Date.now(), plan: await currentPlan() };
  return planCache.plan;
}

/** Weekly plan (see lib/scanPlan.ts). A company is eligible when it was not scanned successfully since plan.coverStart and was not tried yet this week
 *  (failures wait for the next pass), or when an admin forced it. Live feeds (own refreshMinutes) keep their short interval.
 *  Order: forced first, then first category, then the company that has waited longest (never scanned = first). */
async function claimDue(limit: number): Promise<CompanyRow[]> {
  const sc = scope(), plan = await planNow();
  const cover = `$${sc.args.length + 3}`, week = `$${sc.args.length + 4}`;
  const r = await withRetry(() => pool.query(
    `UPDATE companies SET next_attempt = now() + ($2 || ' minutes')::interval
     WHERE key IN (SELECT key FROM companies WHERE enabled AND next_attempt <= now()${sc.sql}
                     AND (not_possible IS NULL OR scan_force) AND ((config ? 'refreshMinutes') OR scan_force OR ((last_success IS NULL OR last_success < ${cover}::timestamptz) AND (last_attempt IS NULL OR last_attempt < ${week}::timestamptz)))
                   ORDER BY scan_force DESC, tier, last_success NULLS FIRST, next_attempt LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING key,name,slug,ats,categories,config,job_count,consecutive_failures`, [limit, String(LEASE_MIN), ...sc.args, plan.coverStart.toISOString(), plan.weekStart.toISOString()]));
  return r.rows;
}

/** Counters for this process, shown as progress lines and in the final summary of a scheduled run. */
export const runStats = { ok: 0, failed: 0, rateLimited: 0, jobs: 0, started: Date.now(), failures: [] as { name: string; ats: string; error: string }[], fetchedList: [] as [string, string, number][] }; // fetchedList: [name, source, jobs] of every company fetched OK

export async function processCompany(c: CompanyRow) {
  return sems[c.ats].run(async () => {
    try {
      const r = await ingestCompany(c);
      await recordSuccess(c, r.open);
      runStats.ok++; runStats.jobs += r.seen;
      if (runStats.fetchedList.length < 3000) runStats.fetchedList.push([c.name, c.ats, r.seen]);
      log(`✓ ${c.name} (${c.ats}) ${r.seen} jobs`);
      return true;
    } catch (e) {
      let verdict = "retry";
      try { verdict = await recordFailure(c, e); } catch (e2) { log(`! could not record failure for ${c.key}: ${(e2 as Error).message}`); }
      if (verdict === "rate-limited") runStats.rateLimited++; else runStats.failed++;
      if (runStats.failures.length < 40) runStats.failures.push({ name: c.name, ats: c.ats, error: `${verdict}: ${(e as Error).message}`.slice(0, 160) });
      log(`✗ ${c.name} (${c.ats}) [${verdict}] ${(e as Error).message}`);
      return false;
    }
  });
}

export async function maintenance() {
  const r = await runRetention(); // all lifecycle rules live in src/lib/retention.ts
  if (r.closedByDeadline + r.closedStale + r.deletedClosed + r.deletedByAge + r.forgotten)
    log(`maintenance: closed ${r.closedByDeadline} expired + ${r.closedStale} stale; deleted ${r.deletedClosed} closed + ${r.deletedByAge} past max age`);
}

const MAX_INFLIGHT = Number(process.env.INGEST_CONCURRENCY ?? 30);
const running = new Set<string>();
let storageWarned = false;

/**
 * Rolling pool: keeps up to MAX_INFLIGHT companies in flight, claiming new due work as slots free up,
 * so one slow site (e.g. a browser scrape) never blocks the rest.
 * exitWhenIdle=true makes it a one-shot run (used by `npm run ingest`).
 */
export async function pump(stop: { stopped: boolean }, exitWhenIdle = false) {
  const inflight = new Set<Promise<unknown>>();
  let dbBackoff = 2000, lastMaint = 0, lastProgress = Date.now(), lastBeat = 0;
  while (!stop.stopped) {
    try {
      if (Date.now() - lastBeat > 60_000) { lastBeat = Date.now(); await setMeta("worker_heartbeat", new Date().toISOString()); } // once a minute is plenty
      if (process.env.RUN_MAINTENANCE !== "0" && Date.now() - lastMaint > 5 * 60_000) { await maintenance(); lastMaint = Date.now(); }
      let claimed = 0;
      const room = MAX_INFLIGHT - inflight.size;
      if (room > 0 && await intakeBlocked()) { // the jobs database is full: adding more would break the site. Cleanup ran above; try again at the next check.
        if (!storageWarned) { storageWarned = true; const s = await storage(); log(`STORAGE FULL: ${s ? Math.round(s.mb) : "?"} MB used of ${s?.limitMb ?? "?"} MB. No new companies are fetched until space is freed.`); }
      } else if (room > 0) {
        for (const c of await claimDue(room)) {
          if (running.has(c.key)) continue; // still running from an earlier lease
          running.add(c.key); claimed++;
          const p: Promise<unknown> = processCompany(c).finally(() => { inflight.delete(p); running.delete(c.key); });
          inflight.add(p);
        }
      }
      dbBackoff = 2000;
      if (exitWhenIdle && Date.now() - lastProgress > 120_000) { // quiet stretches (slow or rate-limited sites) should not look like a hang
        lastProgress = Date.now();
        log(`… working: ${runStats.ok} ok, ${runStats.rateLimited} rate-limited, ${runStats.failed} failed so far, ${inflight.size} running (${Math.round((Date.now() - runStats.started) / 60000)} min in)`);
      }
      if (exitWhenIdle && !claimed && !inflight.size) break;
      await sleep(claimed ? 300 : inflight.size ? 2000 : 5000);
    } catch (e) { // DB down or other unexpected failure: back off and keep the worker alive
      log(`worker loop error: ${(e as Error).message} (retry in ${dbBackoff / 1000}s)`);
      await sleep(dbBackoff); dbBackoff = Math.min(dbBackoff * 2, 60_000);
    }
  }
  // graceful shutdown: let in-flight companies finish, but not forever (slow Workday boards can take minutes).
  // Anything abandoned here is re-queued by its 15-minute lease.
  await Promise.race([Promise.allSettled([...inflight]), sleep(Number(process.env.DRAIN_SECONDS ?? 150) * 1000)]);
}

/** One-shot: force every enabled company due now and process until none are left. */
export async function ingestAllNow() {
  await pool.query(`UPDATE companies SET next_attempt = now(), scan_force = true WHERE enabled AND NOT quarantined`);
  await pump({ stopped: false }, true);
  await maintenance();
  const s = (await pool.query(`SELECT count(*) FILTER (WHERE last_error IS NOT NULL)::int failing, count(*) FILTER (WHERE quarantined)::int quarantined FROM companies`)).rows[0];
  log(`done: ${s.failing} failing, ${s.quarantined} quarantined (see /status)`);
}
