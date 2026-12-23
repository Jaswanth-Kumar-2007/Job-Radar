import { pool } from "@/lib/db";
import { adminUser, sameOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";
const PAGE = 25;

/** Admin only: search jobs. ?q= (title or company) &status=open|closed|all &page= */
export async function GET(req: Request) {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const u = new URL(req.url), q = (u.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 80);
  const status = u.searchParams.get("status") ?? "all", page = Math.max(0, Number(u.searchParams.get("page")) || 0);
  const w: string[] = [], a: unknown[] = [];
  if (q) { a.push(`%${q}%`); w.push(`(lower(title) LIKE $${a.length} OR lower(company) LIKE $${a.length})`); }
  if (status === "open" || status === "closed") { a.push(status); w.push(`status = $${a.length}`); }
  const where = w.length ? "WHERE " + w.join(" AND ") : "";
  try {
    const [rows, total] = await Promise.all([
      pool.query(`SELECT id, title, company, location, status, url, first_seen, last_seen, deadline FROM jobs ${where} ORDER BY first_seen DESC LIMIT ${PAGE} OFFSET ${page * PAGE}`, a),
      pool.query(`SELECT count(*)::int n FROM jobs ${where}`, a),
    ]);
    return Response.json({ page, pageSize: PAGE, total: total.rows[0].n, jobs: rows.rows }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}

/** Body: { action: "close" | "reopen" | "delete", id }. A deleted job is remembered (job_expiry) so the scraper does not add it back. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { action?: string; id?: string };
  if (!b.id) return Response.json({ error: "Missing job id." }, { status: 400 });
  try {
    if (b.action === "close") await pool.query("UPDATE jobs SET status = 'closed' WHERE id = $1", [b.id]);
    else if (b.action === "reopen") await pool.query("UPDATE jobs SET status = 'open', last_seen = now() WHERE id = $1", [b.id]);
    else if (b.action === "delete") {
      await pool.query("INSERT INTO job_expiry (id, company_key) SELECT id, company_key FROM jobs WHERE id = $1 ON CONFLICT (id) DO NOTHING", [b.id]);
      await pool.query("DELETE FROM jobs WHERE id = $1", [b.id]);
    } else return Response.json({ error: "Unknown action." }, { status: 400 });
    return Response.json({ ok: true });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
