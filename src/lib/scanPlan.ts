import { pool } from "./db";

/**
 * The scan calendar. One scan round per week, repeating every 4 weeks, counted from the day the first scan happened (meta key scan_cycle_start):
 *
 *   week 1 (full pass)     every company that has not been scanned successfully since this week began, first category first
 *   week 2 (leftover pass) only the companies that week 1 did not get done (failed, or left off by the time budget): first category first, then second
 *   week 3 (full pass)     like week 1
 *   week 4 (leftover pass) like week 2
 *
 * A company that fails is not retried in the same week; it goes to the front of the next pass. Jobs older than 28 days are removed (retention.ts),
 * which is why a full pass happens at least every 14 days.
 */
export const WEEK_MS = 7 * 24 * 3600_000;

export type ScanPlan = {
  weekNo: number;            // 1-based, counted from the start day
  weekInCycle: 1 | 2 | 3 | 4;
  kind: "full" | "leftover";
  weekStart: Date;
  nextWeekStart: Date;
  /** a company is "covered" when it was scanned successfully at or after this moment */
  coverStart: Date;
};

export function planFor(start: Date, now: Date = new Date()): ScanPlan {
  const k = Math.max(0, Math.floor((+now - +start) / WEEK_MS));
  const weekInCycle = ((k % 4) + 1) as 1 | 2 | 3 | 4;
  const kind = weekInCycle % 2 === 1 ? "full" : "leftover";
  const weekStart = new Date(+start + k * WEEK_MS);
  return { weekNo: k + 1, weekInCycle, kind, weekStart, nextWeekStart: new Date(+weekStart + WEEK_MS), coverStart: kind === "full" ? weekStart : new Date(+weekStart - WEEK_MS) };
}

/** The start day of the cycle; created the first time anything asks (so "from today" means the day of the first scan). */
export async function cycleStart(): Promise<Date> {
  await pool.query(`INSERT INTO meta (k,v) VALUES ('scan_cycle_start', $1) ON CONFLICT (k) DO NOTHING`, [new Date().toISOString()]);
  const v = (await pool.query(`SELECT v FROM meta WHERE k='scan_cycle_start'`)).rows[0]?.v as string;
  return new Date(v);
}

export async function currentPlan(now: Date = new Date()): Promise<ScanPlan> { return planFor(await cycleStart(), now); }

/** What the admin panel shows for one company (never shown to normal users):
 *  issue       the last attempt failed: the error is shown, and the company is tried first in the next pass
 *  scanned     scanned successfully in this round (since plan.coverStart)
 *  not-scanned no error, but not scanned in this round: never scanned, or left off by the time budget; it is waiting for its turn */
export type ScanState = "scanned" | "issue" | "not-scanned" | "not-possible";
export function scanState(c: { last_success: Date | string | null; last_error: string | null; not_possible?: string | null }, plan: ScanPlan): ScanState {
  if (c.not_possible) return "not-possible";
  if (c.last_error) return "issue";
  return c.last_success && +new Date(c.last_success) >= +plan.coverStart ? "scanned" : "not-scanned";
}
/** The same rule in SQL. coverStart is a Date we computed ourselves (never user input), so it is written into the query as a literal. */
export const scanStateSql = (coverStart: Date) => `(CASE WHEN not_possible IS NOT NULL THEN 'not-possible' WHEN last_error IS NOT NULL THEN 'issue' WHEN last_success >= '${coverStart.toISOString()}'::timestamptz THEN 'scanned' ELSE 'not-scanned' END)`;
