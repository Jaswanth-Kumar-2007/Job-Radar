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
  const reset = "next_attempt = now(), consecutive_failures = 0, quarantined = false, last_error = NULL";
  try {
    let r;
    if (b.scope === "all") r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled`);
    else if (b.scope === "failing") r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled AND (consecutive_failures > 0 OR quarantined)`);
    else if (b.scope === "source" && b.source) r = await pool.query(`UPDATE companies SET ${reset} WHERE enabled AND ats = $1`, [b.source]);
    else if (b.scope === "company" && b.company) r = await pool.query(`UPDATE companies SET ${reset} WHERE key = $1`, [b.company]);
    else return Response.json({ error: "Unknown scope." }, { status: 400 });
    return Response.json({ ok: true, queued: r.rowCount }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
