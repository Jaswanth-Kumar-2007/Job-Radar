import { pool, dbMode } from "@/lib/db";
import { adminUser } from "@/lib/auth";
import { getStatus } from "@/lib/query";
import { retentionStats } from "@/lib/retention";
import { metaTime } from "@/lib/keepalive";
import { nextFetchAt } from "@/lib/runs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  try {
    const [status, bySource, due, users, retention, lastRun, nextFetch] = await Promise.all([
      getStatus(),
      pool.query(`SELECT ats, count(*)::int sources, count(*) FILTER (WHERE consecutive_failures=0 AND NOT quarantined AND last_success IS NOT NULL)::int healthy,
                         count(*) FILTER (WHERE consecutive_failures>0 OR quarantined)::int failing, sum(job_count)::int jobs, max(last_success) last_success
                  FROM companies WHERE enabled GROUP BY ats ORDER BY jobs DESC NULLS LAST`),
      pool.query(`SELECT count(*)::int n FROM companies WHERE enabled AND next_attempt <= now()`),
      pool.query(`SELECT count(*)::int n FROM users`),
      retentionStats(),
      metaTime("last_cron_run"),
      nextFetchAt().catch(() => null),
    ]);
    return Response.json({ worker: status.worker, summary: status.summary, problems: status.problems.slice(0, 50), sources: bySource.rows, dueNow: due.rows[0].n, users: users.rows[0].n, db: dbMode(), retention, canDispatch: !!(process.env.GITHUB_DISPATCH_TOKEN && process.env.GITHUB_REPO), lastRun, nextFetch }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
