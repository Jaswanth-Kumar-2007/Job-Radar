import { pool, setMeta } from "./db";
import { storage, type Level } from "./storage";

/**
 * Data retention: how long jobs stay in the database. One place, used by the scraper's cleanup, the admin panel and the docs.
 *
 *  1. Deadline passed            -> closed at once (hidden); deleted EXPIRED_GRACE_DAYS later. Such jobs are never re-added.
 *  2. Employer removed the job   -> closed (unseen for STALE_DAYS (27, see below), or missing from a complete scrape); deleted CLOSED_KEEP_DAYS after last seen.
 *  3. Maximum age (JOB_MAX_AGE_DAYS, default 28, 0 = off): a job is removed 28 days (minus 12 hours, so it never survives the 28th day) after we first discovered it,
 *     even if it is still listed. Its id is remembered (job_expiry) so the next scrape does not bring it back as "new".
 *  Jobs that a user saved or applied to are never deleted by any rule.
 */
export const EXPIRED_GRACE_DAYS = 3;
export const CLOSED_KEEP_DAYS = 30;
export const STALE_DAYS = 27; // a company is scanned at least every 14 days (weekly plan, scanPlan.ts); 27 keeps its jobs through an unreachable stretch, just inside the 28-day limit
export const policy = () => ({
  maxAgeDays: Math.max(0, Math.floor(Number(process.env.JOB_MAX_AGE_DAYS ?? 28)) || 0),
  tombstoneDays: Math.max(30, Math.floor(Number(process.env.JOB_TOMBSTONE_DAYS ?? 180)) || 180),
  expiredGraceDays: EXPIRED_GRACE_DAYS, closedKeepDays: CLOSED_KEEP_DAYS, staleDays: STALE_DAYS,
});

export type CleanupResult = { at: string; closedByDeadline: number; closedStale: number; deletedClosed: number; deletedByAge: number; forgotten: number; storageMb?: number; level?: Level; extra?: { aggregatedCompanies: number; notifications: number; runDetails: number } };

/** The rules actually applied now: stricter when the jobs database is close to its limit (see storage.ts). */
export function effectivePolicy(level: Level) {
  const P = policy();
  if (level === "tight") return { ...P, closedKeepDays: Math.min(P.closedKeepDays, 3), maxAgeDays: P.maxAgeDays ? Math.min(P.maxAgeDays, 21) : 21, tombstoneDays: Math.min(P.tombstoneDays, 45) };
  if (level === "full") return { ...P, closedKeepDays: 1, maxAgeDays: P.maxAgeDays ? Math.min(P.maxAgeDays, 14) : 14, tombstoneDays: Math.min(P.tombstoneDays, 45) };
  return P;
}

/** Run all retention rules once. Safe to run often. */
export async function runRetention(): Promise<CleanupResult> {
  const before = await storage(true);
  const P = effectivePolicy(before?.level ?? "ok");
  const closedByDeadline = (await pool.query(`UPDATE jobs SET status='closed' WHERE status='open' AND deadline < now()`)).rowCount ?? 0;
  const closedStale = (await pool.query(`UPDATE jobs SET status='closed' WHERE status='open' AND last_seen < now() - interval '${P.staleDays} days'`)).rowCount ?? 0;
  const keep = (await pool.query(`SELECT DISTINCT job_id FROM user_jobs`)).rows.map((r) => r.job_id as string); // user database

  const doomed = (await pool.query(
    `SELECT id FROM jobs WHERE status='closed' AND (last_seen < now() - interval '${P.closedKeepDays} days' OR deadline < now() - interval '${P.expiredGraceDays} days') AND NOT (id = ANY($1::text[]))`, [keep])).rows.map((r) => r.id as string);
  await deleteJobs(doomed);

  let deletedByAge = 0;
  if (P.maxAgeDays > 0) {
    for (let round = 0; round < 200; round++) { // up to 400k rows per run, in pages
      const page = (await pool.query(
        `SELECT id, company_key FROM jobs WHERE first_seen < now() - interval '${P.maxAgeDays * 24 - 12} hours' AND NOT (id = ANY($1::text[])) LIMIT 2000`, [keep])).rows as { id: string; company_key: string }[];
      if (!page.length) break;
      await pool.query(
        `INSERT INTO job_expiry (id, company_key) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (id) DO NOTHING`,
        [page.map((r) => r.id), page.map((r) => r.company_key)]);
      await deleteJobs(page.map((r) => r.id));
      deletedByAge += page.length;
    }
  }
  const forgotten = (await pool.query(`DELETE FROM job_expiry WHERE removed_at < now() - interval '${P.tombstoneDays} days'`)).rowCount ?? 0;
  // Small housekeeping that also keeps the databases from growing for nothing.
  const swallow = async (sql: string) => { try { return (await pool.query(sql)).rowCount ?? 0; } catch { return 0; } };
  const extra = {
    // companies created on the fly for aggregator listings that no longer have any job
    aggregatedCompanies: await swallow(`DELETE FROM companies c WHERE c.ats='aggregated' AND NOT c.enabled AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.company_key=c.key)`),
    // in-app notifications (accounts database): 90 days is plenty
    notifications: await swallow(`DELETE FROM notifications WHERE created_at < now() - interval '90 days'`),
    // the per-run company lists are big; keep them for the last four weeks only (the run totals stay for 120 days)
    runDetails: await swallow(`UPDATE meta SET v = (v::jsonb - 'fetchedList')::text WHERE k LIKE 'run:%' AND updated_at < now() - interval '28 days' AND v LIKE '%"fetchedList"%'`),
  };
  const after = deletedByAge + doomed.length > 0 ? await storage(true) : before;
  const res: CleanupResult = { at: new Date().toISOString(), closedByDeadline, closedStale, deletedClosed: doomed.length, deletedByAge, forgotten, storageMb: after ? Math.round(after.mb) : undefined, level: after?.level, extra };
  await setMeta("last_cleanup", JSON.stringify(res));
  return res;
}

async function deleteJobs(ids: string[]) {
  for (let i = 0; i < ids.length; i += 1000) {
    const part = ids.slice(i, i + 1000);
    await pool.query(`DELETE FROM job_sources WHERE job_id = ANY($1::text[])`, [part]); // explicit: do not rely on cascades
    await pool.query(`DELETE FROM jobs WHERE id = ANY($1::text[])`, [part]);
  }
}

/** Numbers for the admin panel. Every query is independent and optional (a standby database may not support all of them). */
export async function retentionStats() {
  const P = policy();
  const one = async <T,>(sql: string, f: (r: Record<string, unknown>) => T): Promise<T | null> => { try { return f((await pool.query(sql)).rows[0] ?? {}); } catch { return null; } };
  const jobs = await one(
    `SELECT count(*)::int total, count(*) FILTER (WHERE status='open')::int open, count(*) FILTER (WHERE status='closed')::int closed,
            count(*) FILTER (WHERE status='open' AND deadline IS NOT NULL)::int with_deadline,
            count(*) FILTER (WHERE status='open' AND deadline BETWEEN now() AND now() + interval '7 days')::int closing_7d,
            min(first_seen) FILTER (WHERE status='open') oldest_seen, max(first_seen) newest_seen
     FROM jobs`, (r) => r);
  const age = P.maxAgeDays > 0 ? await one(
    `SELECT count(*) FILTER (WHERE first_seen < now() - interval '${P.maxAgeDays * 24 - 12} hours')::int due_now,
            count(*) FILTER (WHERE first_seen >= now() - interval '${P.maxAgeDays} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 7)} days')::int next_7d,
            count(*) FILTER (WHERE first_seen >= now() - interval '${Math.max(0, P.maxAgeDays - 7)} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 14)} days')::int next_8_14d,
            count(*) FILTER (WHERE first_seen >= now() - interval '${Math.max(0, P.maxAgeDays - 14)} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 30)} days')::int next_15_30d
     FROM jobs WHERE status='open'`, (r) => r) : null;
  const tomb = await one(`SELECT count(*)::int n FROM job_expiry`, (r) => r.n as number);
  const size = await one(`SELECT pg_database_size(current_database()) b`, (r) => Number(r.b));
  let last: CleanupResult | null = null;
  try { const v = (await pool.query(`SELECT v FROM meta WHERE k='last_cleanup'`)).rows[0]?.v; if (v) last = JSON.parse(v); } catch { /* none yet */ }
  const st = await storage(true);
  return { policy: P, effective: st ? effectivePolicy(st.level) : P, storage: st, jobs, age, tombstones: tomb, jobsDatabaseBytes: size, lastCleanup: last };
}
