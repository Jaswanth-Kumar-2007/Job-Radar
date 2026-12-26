import { pool } from "@/lib/db";
import { adminUser, sameOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";

/**
 * Admin only. Makes the worker fetch again right away by marking sources as due.
 * Body: { scope: "all" | "failing" | "source" | "company", source?: ats, company?: key }
 * The running worker picks them up on its next scheduling tick (seconds); nothing is fetched inside the web request.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { scope?: string; source?: string; company?: string };
  // scan_force: scan these even if they were already covered this week. Their issue stays visible until the scan succeeds.
  const reset = "next_attempt = now(), scan_force = true, consecutive_failures = 0, quarantined = false";
  try {
    let r;
    if (b.scope === "all") r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled`);
    else if (b.scope === "failing") r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled AND (consecutive_failures > 0 OR quarantined)`);
    else if (b.scope === "source" && b.source) r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled AND ats = $1`, [b.source]);
    else if (b.scope === "company" && b.company) r = await pool.query(`UPDATE companies SET ${reset} WHERE key = $1`, [b.company]);
    else return Response.json({ error: "Unknown scope." }, { status: 400 });
    // The scraper runs on GitHub Actions (one round per week, started by the 12-hour check). Starting the workflow now makes "fetch now" immediate.
    // Needs GITHUB_REPO ("owner/name") and GITHUB_DISPATCH_TOKEN (fine-grained token: Actions read+write on that repo).
    let dispatched: boolean | null = null;
    const repo = process.env.GITHUB_REPO, token = process.env.GITHUB_DISPATCH_TOKEN;
    if (repo && token) {
      const g = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/ingest.yml/dispatches`, {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json", "User-Agent": "job-radar" },
        body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main" }),
      }).catch(() => null);
      dispatched = !!g && g.status === 204;
    }
    return Response.json({ ok: true, queued: r.rowCount, dispatched }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
