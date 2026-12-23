import { pool } from "./db";
import { mapJob } from "./query";

/** Jobs matching the user's alert preferences (roles OR skills OR companies, narrowed by categories/levels/remote). */
export async function matchAlerts(userId: number, onlyUnseen: boolean, limit = 50) {
  const pr = (await pool.query(`SELECT * FROM user_prefs WHERE user_id=$1`, [userId])).rows[0];
  if (!pr) return { jobs: [], unread: 0, configured: false };
  const any = pr.roles.length + pr.skills.length + pr.companies.length + pr.categories.length > 0;
  if (!any) return { jobs: [], unread: 0, configured: false };
  const p: unknown[] = [], w: string[] = ["j.status='open'"], or: string[] = [];
  const add = (v: unknown) => `$${p.push(v)}`;
  if (pr.roles.length) or.push(`(${pr.roles.map((r: string) => `j.title ILIKE ${add(`%${r.replace(/[%_\\]/g, "\\$&")}%`)}`).join(" OR ")})`);
  if (pr.skills.length) or.push(`j.skills && ${add(pr.skills)}::text[]`);
  if (pr.companies.length) or.push(`j.company_key = ANY(${add(pr.companies)})`);
  if (pr.categories.length) or.push(`c.categories && ${add(pr.categories)}::text[]`);
  w.push(`(${or.join(" OR ")})`);
  if (pr.levels.length) w.push(`j.level = ANY(${add(pr.levels)})`);
  if (pr.remote_only) w.push("j.remote");
  const since = onlyUnseen ? `AND j.first_seen > ${add(pr.alerts_seen_at)}::timestamptz` : "";
  const base = `FROM jobs j JOIN companies c ON c.key=j.company_key WHERE ${w.join(" AND ")} ${since}`;
  const pc = [...p, pr.alerts_seen_at]; // the count query needs one more parameter: keep its list separate from the first query's
  const [rows, cnt] = await Promise.all([
    pool.query(`SELECT j.id,j.title,j.company,j.company_key,j.location,j.remote,j.url,j.source,j.posted_at,j.deadline,j.deadline_origin,j.first_seen,j.last_seen,j.status,j.skills,j.level,c.categories,c.website
                ${base} ORDER BY COALESCE(j.posted_at, j.first_seen) DESC LIMIT ${limit}`, p),
    // unseen-only already filters on first_seen via `since` (same parameters); otherwise count jobs newer than the last time alerts were opened
    onlyUnseen ? pool.query(`SELECT count(*)::int n ${base}`, p)
               : pool.query(`SELECT count(*)::int n ${base} AND j.first_seen > $${pc.length}::timestamptz`, pc),
  ]);
  return { jobs: rows.rows.map((r) => mapJob(r)), unread: cnt.rows[0].n as number, configured: true };
}

