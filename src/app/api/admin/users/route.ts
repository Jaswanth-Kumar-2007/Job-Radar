import { pool } from "@/lib/db";
import { adminUser, sameOrigin, forgetMe } from "@/lib/auth";
export const dynamic = "force-dynamic";
const PAGE = 25;
const envAdmins = () => (process.env.ADMIN_EMAILS ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** Admin only: list users (search, paging) with their activity counts. */
export async function GET(req: Request) {
  if (!(await adminUser())) return Response.json({ error: "Admins only." }, { status: 403 });
  const u = new URL(req.url), q = (u.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 80);
  const page = Math.max(0, Number(u.searchParams.get("page")) || 0);
  try {
    const where = q ? "WHERE lower(email) LIKE $1 OR lower(coalesce(name,'')) LIKE $1" : "";
    const args: unknown[] = q ? [`%${q}%`] : [];
    const [rows, total] = await Promise.all([
      pool.query(`SELECT u.id, u.email, u.name, u.created_at, u.last_login, u.is_admin,
                         (SELECT count(*)::int FROM user_jobs j WHERE j.user_id=u.id AND j.kind='saved') saved,
                         (SELECT count(*)::int FROM user_jobs j WHERE j.user_id=u.id AND j.kind='applied') applied,
                         (SELECT count(*)::int FROM user_follows f WHERE f.user_id=u.id) follows
                  FROM users u ${where} ORDER BY u.created_at DESC LIMIT ${PAGE} OFFSET ${page * PAGE}`, args),
      pool.query(`SELECT count(*)::int n FROM users ${where}`, args),
    ]);
    const env = envAdmins();
    return Response.json({ page, pageSize: PAGE, total: total.rows[0].n, users: rows.rows.map((r) => ({ ...r, envAdmin: env.includes(String(r.email).toLowerCase()) })) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}

/** Body: { action: "setAdmin" | "signOut" | "delete", id, value? } */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const me = await adminUser();
  if (!me) return Response.json({ error: "Admins only." }, { status: 403 });
  const b = await req.json().catch(() => ({})) as { action?: string; id?: number; value?: boolean };
  const id = Number(b.id);
  if (!Number.isInteger(id)) return Response.json({ error: "Missing user id." }, { status: 400 });
  if (id === me.id && (b.action === "delete" || (b.action === "setAdmin" && !b.value))) return Response.json({ error: "You cannot do that to your own account." }, { status: 400 });
  try {
    if (b.action === "setAdmin") await pool.query("UPDATE users SET is_admin = $2 WHERE id = $1", [id, !!b.value]);
    else if (b.action === "signOut") await pool.query("DELETE FROM sessions WHERE user_id = $1", [id]);
    else if (b.action === "delete") await pool.query("DELETE FROM users WHERE id = $1", [id]);
    else return Response.json({ error: "Unknown action." }, { status: 400 });
    await forgetMe(id).catch(() => {});
    return Response.json({ ok: true });
  } catch { return Response.json({ error: "Database unavailable." }, { status: 503 }); }
}
