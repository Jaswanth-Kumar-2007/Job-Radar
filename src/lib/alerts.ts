import { pool } from "./db";
import { mapJob } from "./query";

/**
 * Jobs matching the user's alert preferences (roles OR skills OR companies OR categories, narrowed by levels/remote).
 * onlyUnseen = only jobs found since the user last pressed "mark as read". Every row says whether it is new (isNew) the same way.
 * `unread` always counts the jobs found since then, whichever rows are returned.
 */
export async function matchAlerts(userId: number, onlyUnseen: boolean, limit = 50, since?: Date) {
  const pr = (await pool.query(`SELECT * FROM user_prefs WHERE user_id=$1`, [userId])).rows[0];
  if (!pr) return { jobs: [], unread: 0, configured: false };
  const any = pr.roles.length + pr.skills.length + pr.companies.length + pr.categories.length > 0;
  if (!any) return { jobs: [], unread: 0, configured: false };
  const p: unknown[] = [], w: string[] = ["j.status='open'"], or: string[] = [];
  const add = (v: unknown) => `$${p.push(v)}`;
  const seen = `${add(since ?? pr.alerts_seen_at)}::timestamptz`; // used by both queries below, so no parameter is left over
  if (pr.roles.length) or.push(`(${pr.roles.map((r: string) => `j.title ILIKE ${add(`%${r.replace(/[%_\\]/g, "\\$&")}%`)}`).join(" OR ")})`);
  if (pr.skills.length) or.push(`j.skills && ${add(pr.skills)}::text[]`);
  if (pr.companies.length) or.push(`j.company_key = ANY(${add(pr.companies)})`);
  if (pr.categories.length) or.push(`c.categories && ${add(pr.categories)}::text[]`);
  w.push(`(${or.join(" OR ")})`);
  if (pr.levels.length) w.push(`j.level = ANY(${add(pr.levels)})`);
  if (pr.remote_only) w.push("j.remote");
  const base = `FROM jobs j JOIN companies c ON c.key=j.company_key WHERE ${w.join(" AND ")}`;
  const [rows, cnt] = await Promise.all([
    pool.query(`SELECT j.id,j.title,j.company,j.company_key,j.location,j.remote,j.url,j.source,j.posted_at,j.deadline,j.deadline_origin,j.first_seen,j.last_seen,j.status,j.skills,j.level,c.categories,c.website,
                       (j.first_seen > ${seen}) AS is_new
                ${base} ${onlyUnseen ? `AND j.first_seen > ${seen}` : ""} ORDER BY COALESCE(j.posted_at, j.first_seen) DESC LIMIT ${limit}`, p),
    pool.query(`SELECT count(*)::int n ${base} AND j.first_seen > ${seen}`, p),
  ]);
  return { jobs: rows.rows.map((r) => mapJob(r)), unread: cnt.rows[0].n as number, configured: true };
}

export type BellItem = { key: string; kind: "job" | "watch" | "deadline"; title: string; sub: string; url: string; at: string };

/**
 * Everything that is new for the bell: matching jobs found since the user last marked alerts as read, plus unread reminders
 * (deadlines) and followed-company notices. A notice about a job that is already listed as a matching job is shown once.
 * `total` is what the red number on the bell shows, so the number and the list always agree.
 */
export async function bellItems(userId: number, limit = 100) {
  const m = await matchAlerts(userId, true, limit);
  const notes = (await pool.query(`SELECT id, kind, job_id, title, body, url, created_at FROM notifications WHERE user_id=$1 AND read_at IS NULL ORDER BY created_at DESC LIMIT ${limit}`, [userId])).rows;
  const listed = new Set(m.jobs.map((j) => j.id as string));
  const items: BellItem[] = [
    ...m.jobs.map((j): BellItem => ({ key: `job:${j.id}`, kind: "job", title: j.title as string, sub: `${j.company.name} · ${j.location || "Location n/a"}`, url: `/jobs/${encodeURIComponent(j.id as string)}`, at: new Date(j.postedAt ?? j.firstSeen).toISOString() })),
    ...notes.filter((n) => !(n.job_id && listed.has(n.job_id))).map((n): BellItem => ({ key: `n:${n.id}`, kind: n.kind === "deadline" ? "deadline" : "watch", title: n.title, sub: n.body ?? "", url: n.url ?? "/jobs", at: new Date(n.created_at).toISOString() })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at)).slice(0, limit);
  return { items, total: items.length + Math.max(0, m.unread - m.jobs.length), configured: m.configured };
}
