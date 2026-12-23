import { pool, setMeta } from "@/lib/db";

/**
 * Keeps the hourly scraper alive from the website side.
 *
 * GitHub's own schedule can be late, and GitHub switches scheduled workflows OFF after 60 days without repository activity.
 * This checks when the scraper last finished and, if it is overdue, re-enables the workflow and starts it through the GitHub API.
 * It is safe to call often: it does nothing when the scraper ran recently, when a run is already queued or running,
 * or when it already started one in the last 20 minutes.
 *
 * Needs GITHUB_REPO ("owner/name") and GITHUB_DISPATCH_TOKEN (fine-grained token, Actions: read and write). Without them it does nothing.
 */
const STALE_MIN = Number(process.env.KEEPALIVE_STALE_MINUTES ?? 90);
const HOLD_MIN = 20;
const WORKFLOW = "ingest.yml";

export type Keepalive = { action: "fresh" | "running" | "recent-dispatch" | "dispatched" | "failed" | "no-token"; ageMinutes?: number };

const gh = (path: string, init: RequestInit = {}) =>
  fetch(`https://api.github.com/repos/${process.env.GITHUB_REPO}/actions/workflows/${WORKFLOW}${path}`, {
    ...init, signal: AbortSignal.timeout(8000), cache: "no-store",
    headers: { Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "job-radar", ...(init.headers ?? {}) },
  });

export async function metaTime(k: string): Promise<Date | null> {
  const r = await pool.query("SELECT v FROM meta WHERE k = $1", [k]);
  const d = r.rows[0]?.v ? new Date(r.rows[0].v) : null;
  return d && !Number.isNaN(+d) ? d : null;
}

export async function ensureScraperRunning(): Promise<Keepalive> {
  if (!process.env.GITHUB_REPO || !process.env.GITHUB_DISPATCH_TOKEN) return { action: "no-token" };
  const last = await metaTime("last_cron_run");
  const ageMinutes = last ? Math.round((Date.now() - +last) / 60_000) : undefined;
  if (last && ageMinutes! < STALE_MIN) return { action: "fresh", ageMinutes };
  const sent = await metaTime("keepalive_dispatch");
  if (sent && Date.now() - +sent < HOLD_MIN * 60_000) return { action: "recent-dispatch", ageMinutes };
  try {
    const runs = await gh("/runs?per_page=5");
    if (runs.ok) {
      const list = ((await runs.json()) as { workflow_runs?: { status: string }[] }).workflow_runs ?? [];
      if (list.some((x) => ["queued", "in_progress", "waiting", "requested", "pending"].includes(x.status))) return { action: "running", ageMinutes };
    }
    await gh("/enable", { method: "PUT" }).catch(() => null); // a workflow GitHub switched off after 60 idle days comes back on
    const g = await gh("/dispatches", { method: "POST", body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main" }) });
    if (g.status !== 204) return { action: "failed", ageMinutes };
    await setMeta("keepalive_dispatch", new Date().toISOString());
    return { action: "dispatched", ageMinutes };
  } catch { return { action: "failed", ageMinutes }; }
}
