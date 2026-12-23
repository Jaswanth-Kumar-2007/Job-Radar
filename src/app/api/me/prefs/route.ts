import { pool } from "@/lib/db";
import { currentUser, sameOrigin, invalidatesMe } from "@/lib/auth";
export const dynamic = "force-dynamic";

const list = (v: unknown, max = 30, len = 60) => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, len)).filter(Boolean))].slice(0, max) : [];

async function handlePUT(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "Not logged in." }, { status: 401 });
  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!b) return Response.json({ error: "Invalid body." }, { status: 400 });
  const p = { roles: list(b.roles), skills: list(b.skills), companies: list(b.companies), categories: list(b.categories, 10), levels: list(b.levels, 5), remoteOnly: b.remoteOnly === true,
    locations: list(b.locations, 10), employment: list(b.employment, 4).filter((x) => ["internship", "full_time", "part_time", "contract"].includes(x)),
    remindDays: Array.isArray(b.remindDays) ? [...new Set(b.remindDays.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30))].sort((a, c) => a - c).slice(0, 5) : [7, 3, 1],
    remindInapp: b.remindInapp !== false, remindEmail: b.remindEmail === true, watchInapp: b.watchInapp !== false, watchEmail: b.watchEmail === true };
  try {
    await pool.query(
      `INSERT INTO user_prefs (user_id,roles,skills,companies,categories,levels,remote_only,locations,employment,remind_days,remind_inapp,remind_email,watch_inapp,watch_email,alerts_seen_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now() - interval '7 days')
       ON CONFLICT (user_id) DO UPDATE SET roles=$2,skills=$3,companies=$4,categories=$5,levels=$6,remote_only=$7,locations=$8,employment=$9,remind_days=$10,remind_inapp=$11,remind_email=$12,watch_inapp=$13,watch_email=$14,updated_at=now()`,
      [user.id, p.roles, p.skills, p.companies, p.categories, p.levels, p.remoteOnly, p.locations, p.employment, p.remindDays.length ? p.remindDays : [7, 3, 1], p.remindInapp, p.remindEmail, p.watchInapp, p.watchEmail]);
    return Response.json({ ok: true, prefs: p }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Could not save right now." }, { status: 503 }); }
}

export const PUT = invalidatesMe(handlePUT);
