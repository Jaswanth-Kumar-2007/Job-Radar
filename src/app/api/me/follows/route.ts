import { pool } from "@/lib/db";
import { currentUser, sameOrigin, invalidatesMe } from "@/lib/auth";
import { logoUrl } from "@/lib/query";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

/** Followed companies with hiring stats and 12-week hiring activity (jobs first discovered per week, excluding a company's initial backlog). */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  try {
    const fol = await pool.query(`SELECT company_key, created_at FROM user_follows WHERE user_id=$1`, [user.id]); // user database
    const keys = fol.rows.map((r) => r.company_key as string), at = new Map<string, Date>(fol.rows.map((r) => [r.company_key, r.created_at]));
    if (!keys.length) return Response.json({ data: [] }, { headers: H });
    const cos = await pool.query( // jobs database
      `SELECT c.key, c.name, c.categories, c.website,
              (SELECT count(*)::int FROM jobs j WHERE j.company_key=c.key AND j.status='open') open_jobs,
              (SELECT count(*)::int FROM jobs j WHERE j.company_key=c.key AND j.status='open' AND j.first_seen > now() - interval '7 days' AND j.first_seen > coalesce(c.first_scraped_at,'-infinity') + interval '2 hours') new_7d
       FROM companies c WHERE c.key = ANY($1::text[]) ORDER BY open_jobs DESC`, [keys]);
    const act = await pool.query(
      `SELECT j.company_key, date_trunc('week', j.first_seen)::date w, count(*)::int n
       FROM jobs j JOIN companies c ON c.key=j.company_key AND c.key = ANY($1::text[])
       WHERE j.first_seen > now() - interval '12 weeks' AND j.first_seen > coalesce(c.first_scraped_at,'-infinity') + interval '2 hours' GROUP BY 1,2 ORDER BY 2`, [keys]);
    const by = new Map<string, { w: string; n: number }[]>();
    for (const r of act.rows) (by.get(r.company_key) ?? by.set(r.company_key, []).get(r.company_key)!).push({ w: new Date(r.w).toISOString().slice(0, 10), n: r.n });
    return Response.json({ data: cos.rows.map((r) => ({ key: r.key, name: r.name, categories: r.categories, logo: logoUrl(r.website), followedAt: at.get(r.key), openJobs: r.open_jobs, newLast7Days: r.new_7d, activity: by.get(r.key) ?? [] })) }, { headers: H });
  } catch { return Response.json({ error: "Watchlist is temporarily unavailable." }, { status: 503 }); }
}

async function handlePOST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const b = await req.json().catch(() => null) as { company?: string; follow?: boolean } | null;
  if (!b?.company || typeof b.company !== "string") return Response.json({ error: "company required" }, { status: 400 });
  try {
    if (b.follow === false) await pool.query(`DELETE FROM user_follows WHERE user_id=$1 AND company_key=$2`, [user.id, b.company]);
    else {
      const n = (await pool.query(`SELECT count(*)::int n FROM user_follows WHERE user_id=$1`, [user.id])).rows[0].n as number;
      if (n >= 200) return Response.json({ error: "Watchlist limit reached (200)." }, { status: 400 });
      if (!(await pool.query(`SELECT 1 FROM companies WHERE key=$1`, [b.company])).rowCount) return Response.json({ error: "Unknown company." }, { status: 404 }); // jobs database
      await pool.query(`INSERT INTO user_follows (user_id, company_key) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [user.id, b.company]);
      await pool.query(`INSERT INTO user_prefs (user_id, alerts_seen_at) VALUES ($1, now()) ON CONFLICT DO NOTHING`, [user.id]);
    }
    return Response.json({ ok: true }, { headers: H });
  } catch { return Response.json({ error: "Could not update the watchlist right now." }, { status: 503 }); }
}

export const POST = invalidatesMe(handlePOST);
