import { pool, setMeta } from "./db";

/**
 * Data retention: how long jobs stay in the database. One place, used by the scraper's cleanup, the admin panel and the docs.
 *
 *  1. Deadline passed            -> closed at once (hidden); deleted EXPIRED_GRACE_DAYS later. Such jobs are never re-added.
 *  2. Employer removed the job   -> closed (unseen for STALE_DAYS (10, longer than the weekly fetch), or missing from a complete scrape); deleted CLOSED_KEEP_DAYS after last seen.
 *  3. Maximum age (JOB_MAX_AGE_DAYS, default 30, 0 = off): a job is removed that many days after we first discovered it,
 *     even if it is still listed. Its id is remembered (job_expiry) so the next scrape does not bring it back as "new".
 *  Jobs that a user saved or applied to are never deleted by any rule.
 */
export const EXPIRED_GRACE_DAYS = 3;
export const CLOSED_KEEP_DAYS = 30;
export const STALE_DAYS = 10; // longer than the weekly fetch + one retry, so a company that is briefly unreachable does not lose its jobs
export const policy = () => ({
  maxAgeDays: Math.max(0, Math.floor(Number(process.env.JOB_MAX_AGE_DAYS ?? 30)) || 0),
  tombstoneDays: Math.max(30, Math.floor(Number(process.env.JOB_TOMBSTONE_DAYS ?? 180)) || 180),
  expiredGraceDays: EXPIRED_GRACE_DAYS, closedKeepDays: CLOSED_KEEP_DAYS, staleDays: STALE_DAYS,
});

export type CleanupResult = { at: string; closedByDeadline: number; closedStale: number; deletedClosed: number; deletedByAge: number; forgotten: number };

/** Run all retention rules once. Safe to run often. */
export async function runRetention(): Promise<CleanupResult> {
  const P = policy();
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
        `SELECT id, company_key FROM jobs WHERE first_seen < now() - interval '${P.maxAgeDays} days' AND NOT (id = ANY($1::text[])) LIMIT 2000`, [keep])).rows as { id: string; company_key: string }[];
      if (!page.length) break;
      await pool.query(
        `INSERT INTO job_expiry (id, company_key) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (id) DO NOTHING`,
        [page.map((r) => r.id), page.map((r) => r.company_key)]);
      await deleteJobs(page.map((r) => r.id));
      deletedByAge += page.length;
    }
  }
  const forgotten = (await pool.query(`DELETE FROM job_expiry WHERE removed_at < now() - interval '${P.tombstoneDays} days'`)).rowCount ?? 0;
  const res: CleanupResult = { at: new Date().toISOString(), closedByDeadline, closedStale, deletedClosed: doomed.length, deletedByAge, forgotten };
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
    `SELECT count(*) FILTER (WHERE first_seen < now() - interval '${P.maxAgeDays} days')::int due_now,
            count(*) FILTER (WHERE first_seen >= now() - interval '${P.maxAgeDays} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 7)} days')::int next_7d,
            count(*) FILTER (WHERE first_seen >= now() - interval '${Math.max(0, P.maxAgeDays - 7)} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 14)} days')::int next_8_14d,
            count(*) FILTER (WHERE first_seen >= now() - interval '${Math.max(0, P.maxAgeDays - 14)} days' AND first_seen < now() - interval '${Math.max(0, P.maxAgeDays - 30)} days')::int next_15_30d
     FROM jobs WHERE status='open'`, (r) => r) : null;
  const tomb = await one(`SELECT count(*)::int n FROM job_expiry`, (r) => r.n as number);
  const size = await one(`SELECT pg_database_size(current_database()) b`, (r) => Number(r.b));
  let last: CleanupResult | null = null;
  try { const v = (await pool.query(`SELECT v FROM meta WHERE k='last_cleanup'`)).rows[0]?.v; if (v) last = JSON.parse(v); } catch { /* none yet */ }
  return { policy: P, jobs, age, tombstones: tomb, jobsDatabaseBytes: size, lastCleanup: last };
}
