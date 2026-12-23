import { pool } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { rget, rset } from "@/lib/redis";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };

/** Session bootstrap for the client: who am I, my saved/applied job ids, my alert preferences. */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ user: null }, { headers: H });
  const hit = await rget<object>(`me:${user.id}`); // invalidated by every write route (forgetMe)
  if (hit) return Response.json({ user, ...hit }, { headers: H });
  try {
    const [jobs, prefs, fol] = await Promise.all([
      pool.query(`SELECT job_id, kind FROM user_jobs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 2000`, [user.id]),
      pool.query(`SELECT roles,skills,companies,categories,levels,remote_only,locations,employment,remind_days,remind_inapp,remind_email,watch_inapp,watch_email FROM user_prefs WHERE user_id=$1`, [user.id]),
      pool.query(`SELECT company_key FROM user_follows WHERE user_id=$1`, [user.id]),
    ]);
    const p = prefs.rows[0] ?? { roles: [], skills: [], companies: [], categories: [], levels: [], remote_only: false, locations: [], employment: [], remind_days: [7, 3, 1], remind_inapp: true, remind_email: false, watch_inapp: true, watch_email: false };
    const body = {
      saved: jobs.rows.filter((r) => r.kind === "saved").map((r) => r.job_id), applied: jobs.rows.filter((r) => r.kind === "applied").map((r) => r.job_id),
      prefs: { roles: p.roles, skills: p.skills, companies: p.companies, categories: p.categories, levels: p.levels, remoteOnly: p.remote_only, locations: p.locations ?? [], employment: p.employment ?? [], remindDays: p.remind_days ?? [7, 3, 1], remindInapp: p.remind_inapp, remindEmail: p.remind_email, watchInapp: p.watch_inapp, watchEmail: p.watch_email },
      follows: fol.rows.map((r) => r.company_key),
    };
    void rset(`me:${user.id}`, body, 300);
    return Response.json({ user, ...body }, { headers: H });
  } catch { return Response.json({ user, saved: [], applied: [], follows: [], prefs: null, degraded: true }, { headers: H }); }
}
