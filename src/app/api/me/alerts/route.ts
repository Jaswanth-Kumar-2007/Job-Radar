import { pool } from "@/lib/db";
import { currentUser, sameOrigin } from "@/lib/auth";
import { bellItems, matchAlerts } from "@/lib/alerts";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const countOnly = new URL(req.url).searchParams.get("count") === "1";
  try {
    const q = new URL(req.url).searchParams;
    if (q.get("bell") === "1") return Response.json(await bellItems(user.id), { headers: H }); // the bell popup list
    if (countOnly) { const b = await bellItems(user.id); return Response.json({ unread: b.total, configured: b.configured }, { headers: H }); } // the number on the bell
    return Response.json(await matchAlerts(user.id, false, 50), { headers: H });
  } catch { return Response.json({ error: "Alerts are temporarily unavailable." }, { status: 503 }); }
}

/** POST = mark everything as read: the matching jobs found so far and every reminder (clears the bell). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  await pool.query(`UPDATE user_prefs SET alerts_seen_at=now() WHERE user_id=$1`, [user.id]).catch(() => {});
  await pool.query(`UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL`, [user.id]).catch(() => {});
  return Response.json({ ok: true }, { headers: H });
}
