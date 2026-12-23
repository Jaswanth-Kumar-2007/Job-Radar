import { pool } from "@/lib/db";
import { currentUser, sameOrigin } from "@/lib/auth";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  try {
    const r = await pool.query(`SELECT id, kind, job_id, title, body, url, created_at, read_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 60`, [user.id]);
    return Response.json({ data: r.rows.map((x) => ({ id: Number(x.id), kind: x.kind, jobId: x.job_id, title: x.title, body: x.body, url: x.url, createdAt: x.created_at, read: !!x.read_at })), unread: r.rows.filter((x) => !x.read_at).length }, { headers: H });
  } catch { return Response.json({ error: "Notifications are temporarily unavailable." }, { status: 503 }); }
}

/** POST {} marks all as read; POST {id} marks one. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const b = await req.json().catch(() => ({})) as { id?: number };
  await pool.query(b.id ? `UPDATE notifications SET read_at=now() WHERE user_id=$1 AND id=$2 AND read_at IS NULL` : `UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, b.id ? [user.id, b.id] : [user.id]).catch(() => {});
  return Response.json({ ok: true }, { headers: H });
}
