import { pool } from "./db";

/**
 * Storage guard for the jobs database (Neon plan = 1 GB (1024 MB)). Everything that grows the database asks this first.
 *
 *   ok     < 80 %   normal rules
 *   watch  80-90 %  normal rules, shown in the admin panel
 *   tight  90-95 %  retention gets stricter (closed jobs kept 3 days, max age 21 days, removed ids remembered 45 days)
 *   full   >= 95 %  max age 14 days, and a fetch run stops adding companies once the real data (size minus space that deleted rows left behind)
 *                   is still above 98 % of the limit
 *
 * Limit: JOBS_DB_LIMIT_MB (default 1024). Neon's console can show a little more than pg_database_size, so keep a margin.
 */
export const LIMIT_MB = Math.max(50, Number(process.env.JOBS_DB_LIMIT_MB ?? 1024) || 1024);
export type Level = "ok" | "watch" | "tight" | "full";
export type Storage = { mb: number; reusableMb: number; limitMb: number; pct: number; level: Level };

export const levelOf = (mb: number): Level => { const p = mb / LIMIT_MB; return p >= 0.95 ? "full" : p >= 0.9 ? "tight" : p >= 0.8 ? "watch" : "ok"; };

let cache: { at: number; v: Storage } | null = null;

/** Size of the jobs database now. Cached for a minute. Returns null if it cannot be measured (never blocks a run). */
export async function storage(force = false): Promise<Storage | null> {
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.v;
  try {
    const r = await pool.query(`SELECT pg_database_size(current_database())::float8 b`);
    // Deleted rows leave free pages that new rows reuse, but the size does not shrink. Estimate that free part from the dead rows of the big table.
    let reusable = 0;
    try {
      const j = await pool.query(`SELECT n_dead_tup::float8 dead, n_live_tup::float8 live, pg_relation_size(relid)::float8 bytes FROM pg_stat_user_tables WHERE relname='jobs'`);
      const x = j.rows[0]; if (x && x.live + x.dead > 0) reusable = (x.dead * x.bytes) / (x.live + x.dead);
    } catch { /* optional */ }
    const mb = Number(r.rows[0].b) / 1048576, re = reusable / 1048576;
    const v: Storage = { mb, reusableMb: re, limitMb: LIMIT_MB, pct: Math.round((mb / LIMIT_MB) * 100), level: levelOf(mb) };
    cache = { at: Date.now(), v };
    return v;
  } catch { return null; }
}

/** True when a fetch run should stop adding data: real data (size minus reusable space) is above 98 % of the limit. */
export async function intakeBlocked(): Promise<boolean> {
  const s = await storage();
  return !!s && s.mb - s.reusableMb >= LIMIT_MB * 0.98;
}
