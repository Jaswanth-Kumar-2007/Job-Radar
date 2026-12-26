import { Client } from "pg";
import { cleanUrl } from "@/lib/db";

/**
 * Keeps the scheduled scraper alive from the website side, without touching the jobs database.
 *
 * GitHub's own schedule is unreliable (it is often late and sometimes skipped), and GitHub switches scheduled workflows OFF after 60 days
 * without repository activity. The answer to "did the scraper run lately?" comes from GitHub itself (the workflow's run history), not from
 * our database, so a frequent ping (cron-job.org every hour) does not wake Neon and burn its free compute hours.
 *
 * The scraper runs one round per week (see scanPlan.ts). If no run succeeded for KEEPALIVE_STALE_MINUTES (8 days), nothing is queued or running and none was
 * started recently, it re-enables the workflow and starts it. After a run that FAILED it waits 12 hours and starts another one.
 * It also starts the standby copy (sync-standby.yml) when a scrape has finished since the last copy. It is safe to call as often as you like.
 * Needs GITHUB_REPO ("owner/name") and GITHUB_DISPATCH_TOKEN (fine-grained token, Actions: read and write). Without them it does nothing.
 *
 * It also sends a tiny "SELECT 1" to the accounts databases (Supabase). Supabase pauses free projects after about a week without
 * activity, and the standby is otherwise never used.
 */
const STALE_MIN = Number(process.env.KEEPALIVE_STALE_MINUTES ?? 8 * 24 * 60); // the scraper runs weekly: overdue = 8 days
const HOLD_MIN = 20;          // after a start request, wait this long before asking again
const HOLD_FAILED_MIN = 12 * 60; // after a run that FAILED, wait 12 hours, then try again
const WORKFLOW = "ingest.yml";
const STANDBY = "sync-standby.yml";

export type Keepalive = { action: "fresh" | "running" | "recent-dispatch" | "dispatched" | "failed" | "no-token"; ageMinutes?: number; awake?: number; standby?: "started" | "up-to-date" | "waiting" | "failed" | "skipped" };

const gh = (path: string, init: RequestInit = {}, workflow = WORKFLOW) =>
  fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}/actions/workflows/${workflow}${path}`, {
    ...init, signal: AbortSignal.timeout(8000), cache: "no-store",
    headers: { Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "job-radar", ...(init.headers ?? {}) },
  });

/** Reads one meta timestamp from the jobs database. Used by the admin page only, never by the keep-alive ping. */
export async function metaTime(k: string): Promise<Date | null> {
  const { pool } = await import("@/lib/db");
  const r = await pool.query("SELECT v FROM meta WHERE k = $1", [k]);
  const d = r.rows[0]?.v ? new Date(r.rows[0].v) : null;
  return d && !Number.isNaN(+d) ? d : null;
}

/** One cheap query per accounts database so free Supabase projects do not pause for inactivity. Never throws. */
async function keepAccountsAwake(): Promise<number> {
  const urls = [process.env.DATABASE_URL, ...(process.env.DATABASE_FALLBACK_URLS ?? "").split(",")].map((x) => (x ?? "").trim()).filter(Boolean);
  const results = await Promise.all(urls.map(async (url) => {
    const c = new Client({ connectionString: cleanUrl(url), ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false }, connectionTimeoutMillis: 6000, statement_timeout: 6000 });
    try { await c.connect(); await c.query("SELECT 1"); return true; } catch { return false; } finally { await c.end().catch(() => {}); }
  }));
  return results.filter(Boolean).length;
}

type Run = { status: string; conclusion: string | null; created_at: string; updated_at: string };
const ACTIVE = ["queued", "in_progress", "waiting", "requested", "pending"];

async function runsOf(workflow: string): Promise<Run[] | null> {
  const res = await gh("/runs?per_page=10", {}, workflow);
  return res.ok ? ((await res.json()) as { workflow_runs?: Run[] }).workflow_runs ?? [] : null;
}

/** GitHub switches scheduled workflows off after 60 days without repository activity. Turn "Check schedule" back on. Best effort. */
async function keepCheckScheduleOn() {
  try {
    const r = await gh("", {}, "schedule.yml");
    if (r.ok && ((await r.json()) as { state?: string }).state === "disabled_inactivity") await gh("/enable", { method: "PUT" }, "schedule.yml");
  } catch { /* the keep-alive still starts the scraper by itself when it is overdue */ }
}

/** The standby copy is due when a scrape finished after the last good copy. A failed copy is tried again after 12 hours. */
async function ensureStandbyCopied(ingest: Run[]): Promise<Keepalive["standby"]> {
  try {
    const copies = await runsOf(STANDBY);
    if (!copies) return "failed";
    if (ingest.some((x) => ACTIVE.includes(x.status)) || copies.some((x) => ACTIVE.includes(x.status))) return "waiting";
    const scraped = ingest.find((x) => x.conclusion === "success");
    if (!scraped) return "waiting";
    const copied = copies.find((x) => x.conclusion === "success");
    if (copied && +new Date(copied.created_at) > +new Date(scraped.created_at)) return "up-to-date";
    if (copies[0] && (Date.now() - +new Date(copies[0].created_at)) / 60_000 < (copies[0].conclusion === "success" ? HOLD_MIN : HOLD_FAILED_MIN)) return "waiting";
    const g = await gh("/dispatches", { method: "POST", body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main" }) }, STANDBY);
    return g.status === 204 ? "started" : "failed";
  } catch { return "failed"; }
}

export async function ensureScraperRunning(): Promise<Keepalive> {
  const awake = await keepAccountsAwake().catch(() => 0);
  if (!process.env.GITHUB_REPO || !process.env.GITHUB_DISPATCH_TOKEN) return { action: "no-token", awake };
  try {
    const runs = await runsOf(WORKFLOW);
    if (!runs) return { action: "failed", awake };
    const [standby] = await Promise.all([ensureStandbyCopied(runs), keepCheckScheduleOn()]);
    if (runs.some((x) => ACTIVE.includes(x.status))) return { action: "running", awake, standby };
    const ok = runs.find((x) => x.conclusion === "success");
    const ageMinutes = ok ? Math.round((Date.now() - +new Date(ok.updated_at)) / 60_000) : undefined;
    if (ok && ageMinutes! < STALE_MIN) return { action: "fresh", ageMinutes, awake, standby };
    const newest = runs[0];
    if (newest) {
      const since = (Date.now() - +new Date(newest.created_at)) / 60_000;
      if (since < (newest.conclusion === "success" ? HOLD_MIN : HOLD_FAILED_MIN)) return { action: "recent-dispatch", ageMinutes, awake, standby };
    }
    await gh("/enable", { method: "PUT" }).catch(() => null); // a workflow GitHub switched off after 60 idle days comes back on
    const g = await gh("/dispatches", { method: "POST", body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main" }) });
    return { action: g.status === 204 ? "dispatched" : "failed", ageMinutes, awake, standby };
  } catch { return { action: "failed", awake }; }
}
