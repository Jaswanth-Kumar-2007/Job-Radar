import { pool } from "@/lib/db";
import { currentUser, sameOrigin } from "@/lib/auth";
import { matchAlerts } from "@/lib/alerts";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const countOnly = new URL(req.url).searchParams.get("count") === "1";
  try {
    const r = await matchAlerts(user.id, false, countOnly ? 1 : 50);
    const n = (await pool.query(`SELECT count(*)::int n FROM notifications WHERE user_id=$1 AND read_at IS NULL`, [user.id])).rows[0].n as number;
    return Response.json(countOnly ? { unread: r.unread + n, configured: r.configured } : { ...r, unread: r.unread + n }, { headers: H });
  } catch { return Response.json({ error: "Alerts are temporarily unavailable." }, { status: 503 }); }
}

/** POST = mark everything as seen (clears the unread badge). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  await pool.query(`UPDATE user_prefs SET alerts_seen_at=now() WHERE user_id=$1`, [user.id]).catch(() => {});
  await pool.query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, [user.id]).catch(() => {});
  return Response.json({ ok: true }, { headers: H });
}
