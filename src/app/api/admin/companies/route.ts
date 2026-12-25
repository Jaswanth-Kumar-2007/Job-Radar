import { pool } from "@/lib/db";
import { adminUser, sameOrigin } from "@/lib/auth";
import { recentRuns, runFetched } from "@/lib/runs";
export const dynamic = "force-dynamic";
const PAGE = 30;

/** Admin only: every tracked company with its scraper state. ?q= &ats= &state=all|healthy|failing|quarantined|disabled &page= */
export async function GET(req: Request) {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const u = new URL(req.url);
  const runId = u.searchParams.get("run"); // ?run=<id>: the companies fetched OK in that scraper run
  if (runId) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(runId)) return Response.json({ error: "Bad run id." }, { status: 400 });
    try { return Response.json({ fetched: await runFetched(runId) }, { headers: { "Cache-Control": "no-store" } }); }
    catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
  }
  const q = (u.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 80);
  const ats = u.searchParams.get("ats") ?? "", state = u.searchParams.get("state") ?? "all";
  const page = Math.max(0, Number(u.searchParams.get("page")) || 0);
  const w: string[] = [], a: unknown[] = [];
  if (q) { a.push(`%${q}%`); w.push(`(lower(name) LIKE $${a.length} OR lower(key) LIKE $${a.length})`); }
  if (ats) { a.push(ats); w.push(`ats = $${a.length}`); }
  if (state === "healthy") w.push("enabled AND NOT quarantined AND consecutive_failures = 0 AND last_success IS NOT NULL");
  else if (state === "failing") w.push("enabled AND consecutive_failures > 0 AND NOT quarantined");
  else if (state === "quarantined") w.push("quarantined");
  else if (state === "disabled") w.push("NOT enabled");
  else if (state === "never") w.push("enabled AND NOT quarantined AND consecutive_failures = 0 AND last_success IS NULL");
  const where = w.length ? "WHERE " + w.join(" AND ") : "";
  try {
    const [rows, total, kinds, sum, runs] = await Promise.all([
      pool.query(`SELECT key, name, ats, enabled, quarantined, consecutive_failures, last_error, last_success, next_attempt, job_count, website
                  FROM companies ${where} ORDER BY job_count DESC, name LIMIT ${PAGE} OFFSET ${page * PAGE}`, a),
      pool.query(`SELECT count(*)::int n FROM companies ${where}`, a),
      pool.query("SELECT ats, count(*)::int n FROM companies GROUP BY ats ORDER BY n DESC"),
      // How the companies stand right now, whatever the filter is.
      pool.query(`SELECT count(*)::int total,
        count(*) FILTER (WHERE enabled AND NOT quarantined AND consecutive_failures = 0 AND last_success IS NOT NULL)::int healthy,
        count(*) FILTER (WHERE enabled AND consecutive_failures > 0 AND NOT quarantined)::int failing,
        count(*) FILTER (WHERE quarantined)::int quarantined,
        count(*) FILTER (WHERE enabled AND NOT quarantined AND consecutive_failures = 0 AND last_success IS NULL)::int never,
        count(*) FILTER (WHERE NOT enabled)::int disabled,
        count(*) FILTER (WHERE enabled AND last_success > now() - interval '7 days')::int fetched_7d FROM companies`),
      recentRuns(8).catch(() => []), // what the last scraper runs did; empty until the first run after this feature
    ]);
    return Response.json({ page, pageSize: PAGE, total: total.rows[0].n, companies: rows.rows, ats: kinds.rows, summary: sum.rows[0], runs }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}

/** Body: { action: "enable" | "disable" | "retry", key } */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { action?: string; key?: string };
  if (!b.key) return Response.json({ error: "Missing company key." }, { status: 400 });
  try {
    if (b.action === "enable") await pool.query("UPDATE companies SET enabled = true, next_attempt = now() WHERE key = $1", [b.key]);
    else if (b.action === "disable") await pool.query("UPDATE companies SET enabled = false WHERE key = $1", [b.key]);
    else if (b.action === "retry") await pool.query("UPDATE companies SET next_attempt = now(), consecutive_failures = 0, quarantined = false, last_error = NULL WHERE key = $1", [b.key]);
    else return Response.json({ error: "Unknown action." }, { status: 400 });
    return Response.json({ ok: true });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
