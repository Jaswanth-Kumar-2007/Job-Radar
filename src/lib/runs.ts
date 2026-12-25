import { pool } from "@/lib/db";

/** What one scheduled scraper run did, added up over its parallel jobs (main, workday-0, workday-1). Saved by scripts/cron-run.ts. */
export type RunSummary = {
  run: string; trigger: string; startedAt: string; finishedAt: string;
  fetched: number; failed: number; rateLimited: number; jobsSeen: number; minutes: number;
  jobs: number; stoppedByTimeBudget: boolean; failures: { name: string; ats: string; error: string }[];
};

type Row = { run: string; job: string; trigger: string; startedAt: string; finishedAt: string; fetched: number; failed: number; rateLimited: number; jobsSeen: number; minutes: number; stoppedByTimeBudget?: boolean; failures?: RunSummary["failures"]; fetchedList?: [string, string, number][] };

/** The newest runs first. Reads the small `run:<id>:<job>` rows from the meta table; returns [] if there are none yet. */
export async function recentRuns(limit = 8): Promise<RunSummary[]> {
  const r = await pool.query(`SELECT v FROM meta WHERE k LIKE 'run:%' ORDER BY updated_at DESC LIMIT $1`, [limit * 4 + 4]);
  const by = new Map<string, RunSummary>();
  for (const { v } of r.rows) {
    let x: Row;
    try { x = JSON.parse(v); } catch { continue; }
    if (!x?.run) continue;
    const s = by.get(x.run) ?? { run: x.run, trigger: x.trigger, startedAt: x.startedAt, finishedAt: x.finishedAt, fetched: 0, failed: 0, rateLimited: 0, jobsSeen: 0, minutes: 0, jobs: 0, stoppedByTimeBudget: false, failures: [] };
    s.fetched += x.fetched ?? 0; s.failed += x.failed ?? 0; s.rateLimited += x.rateLimited ?? 0; s.jobsSeen += x.jobsSeen ?? 0; s.jobs++;
    s.minutes = Math.max(s.minutes, x.minutes ?? 0); s.stoppedByTimeBudget ||= !!x.stoppedByTimeBudget;
    if (x.startedAt < s.startedAt) s.startedAt = x.startedAt;
    if (x.finishedAt > s.finishedAt) s.finishedAt = x.finishedAt;
    s.failures.push(...(x.failures ?? []));
    by.set(x.run, s);
  }
  return [...by.values()].sort((a, b) => +new Date(b.finishedAt) - +new Date(a.finishedAt)).slice(0, limit).map((s) => ({ ...s, failures: s.failures.slice(0, 40) }));
}

/** Every company fetched OK in one run (all its parallel jobs together): [name, source, jobs seen], sorted by name. */
export async function runFetched(runId: string): Promise<[string, string, number][]> {
  const r = await pool.query(`SELECT v FROM meta WHERE k LIKE $1`, [`run:${runId}:%`]);
  const out: [string, string, number][] = [];
  for (const { v } of r.rows) { try { out.push(...((JSON.parse(v) as Row).fetchedList ?? [])); } catch { /* skip a damaged row */ } }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}

/** Rough time of the next automatic fetch: the middle of the "due again" times of healthy companies. null if nothing was fetched yet. */
export async function nextFetchAt(): Promise<string | null> {
  const r = await pool.query(`SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY next_attempt) AS t FROM companies
                              WHERE enabled AND NOT quarantined AND consecutive_failures = 0 AND last_success IS NOT NULL`);
  return r.rows[0]?.t ? new Date(r.rows[0].t).toISOString() : null;
}
