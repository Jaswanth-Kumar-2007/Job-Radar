import { pool } from "../lib/db";

const log = (m: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

/**
 * Creates in-app notifications:
 *  - "watch": a followed company published a job we newly discovered (not part of that company's first scrape)
 *  - "deadline": a saved job's real, published deadline is within the user's reminder window (one reminder per threshold)
 * Idempotent: notifications.dedupe is unique per user, so running it often is safe.
 */
type N = { user: number; kind: "watch" | "deadline"; job: string; title: string; body: string; url: string; dedupe: string };
async function insertNotifications(rows: N[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const c = rows.slice(i, i + 500);
    const r = await pool.query(
      `INSERT INTO notifications (user_id, kind, job_id, title, body, url, dedupe)
       SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[])
       ON CONFLICT (user_id, dedupe) DO NOTHING`,
      [c.map((x) => x.user), c.map((x) => x.kind), c.map((x) => x.job), c.map((x) => x.title), c.map((x) => x.body), c.map((x) => x.url), c.map((x) => x.dedupe)]);
    n += r.rowCount ?? 0;
  }
  return n;
}

export async function runNotifications() {
  const t0 = new Date();
  // --- watchlist: step 1 (user database) who follows what, and since when
  const fol = (await pool.query(
    `SELECT f.user_id, f.company_key, greatest(p.watch_checked_at, f.created_at) AS since
     FROM user_follows f JOIN user_prefs p ON p.user_id = f.user_id AND p.watch_inapp`)).rows as { user_id: number; company_key: string; since: Date }[];
  let watch = 0;
  if (fol.length) {
    // step 2 (jobs database): open jobs of followed companies discovered after the earliest relevant time
    const keys = [...new Set(fol.map((f) => f.company_key))];
    const min = new Date(Math.min(...fol.map((f) => +new Date(f.since))));
    const jobs = (await pool.query(
      `SELECT j.id, j.title, j.company, j.location, j.company_key, j.first_seen
       FROM jobs j JOIN companies c ON c.key = j.company_key
       WHERE j.company_key = ANY($1::text[]) AND j.status = 'open' AND j.first_seen > $2
         AND j.first_seen > coalesce(c.first_scraped_at, '-infinity') + interval '2 hours'`, [keys, min])).rows;
    const byCo = new Map<string, typeof jobs>();
    for (const j of jobs) (byCo.get(j.company_key) ?? byCo.set(j.company_key, []).get(j.company_key)!).push(j);
    const out: N[] = [];
    for (const f of fol) for (const j of byCo.get(f.company_key) ?? []) if (+new Date(j.first_seen) > +new Date(f.since))
      out.push({ user: f.user_id, kind: "watch", job: j.id, title: j.title, body: j.company + (j.location ? " · " + j.location : ""), url: "/jobs?job=" + j.id, dedupe: "watch:" + j.id });
    watch = await insertNotifications(out);
    await pool.query(`UPDATE user_prefs SET watch_checked_at = $1 WHERE user_id IN (SELECT DISTINCT user_id FROM user_follows)`, [t0]);
  }

  // --- deadline reminders: saved jobs (user database) whose real deadline is inside the user's reminder window (jobs database)
  const saved = (await pool.query(
    `SELECT uj.user_id, uj.job_id, p.remind_days FROM user_jobs uj JOIN user_prefs p ON p.user_id = uj.user_id AND p.remind_inapp WHERE uj.kind = 'saved'`)).rows as { user_id: number; job_id: string; remind_days: number[] }[];
  let dl = 0;
  if (saved.length) {
    const ids = [...new Set(saved.map((s) => s.job_id))];
    const jobs = new Map<string, { id: string; title: string; company: string; deadline: Date }>();
    for (let i = 0; i < ids.length; i += 2000)
      for (const j of (await pool.query(`SELECT id, title, company, deadline FROM jobs WHERE id = ANY($1::text[]) AND status = 'open' AND deadline > now()`, [ids.slice(i, i + 2000)])).rows) jobs.set(j.id, j);
    const out: N[] = [], now = Date.now();
    for (const s of saved) {
      const j = jobs.get(s.job_id); if (!j) continue;
      const left = +new Date(j.deadline) - now;
      const th = (s.remind_days ?? [7, 3, 1]).filter((d) => left <= d * 86400_000).sort((a, b) => a - b)[0];
      if (th === undefined) continue;
      out.push({ user: s.user_id, kind: "deadline", job: j.id, title: j.title,
        body: j.company + " · " + (left < 86400_000 ? "closes within 24 hours" : `closes in ${Math.ceil(left / 86400_000)} days`), url: "/jobs?job=" + j.id, dedupe: `deadline:${j.id}:${th}` });
    }
    dl = await insertNotifications(out);
  }
  if (watch + dl) log(`notifications: ${watch} watchlist, ${dl} deadline reminders`);
}
