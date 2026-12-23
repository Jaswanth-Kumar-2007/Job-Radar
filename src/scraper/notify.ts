import { pool } from "../lib/db";

const log = (m: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

/**
 * Creates in-app notifications:
 *  - "watch": a followed company published a job we newly discovered (not part of that company's first scrape)
 *  - "deadline": a saved job's real, published deadline is within the user's reminder window (one reminder per threshold)
 * Idempotent: notifications.dedupe is unique per user, so running it often is safe.
 */
export async function runNotifications() {
  const t0 = (await pool.query(`SELECT now() AS t`)).rows[0].t as Date;
  const watch = await pool.query(
    `INSERT INTO notifications (user_id, kind, job_id, title, body, url, dedupe)
     SELECT f.user_id, 'watch', j.id, j.title, j.company || coalesce(' · ' || j.location, ''), '/jobs?job=' || j.id, 'watch:' || j.id
     FROM user_follows f
     JOIN user_prefs p ON p.user_id = f.user_id AND p.watch_inapp
     JOIN companies c ON c.key = f.company_key
     JOIN jobs j ON j.company_key = f.company_key AND j.status = 'open' AND j.first_seen > greatest(p.watch_checked_at, f.created_at)
     WHERE j.first_seen > coalesce(c.first_scraped_at, '-infinity') + interval '2 hours'
     ON CONFLICT (user_id, dedupe) DO NOTHING`);
  await pool.query(`UPDATE user_prefs SET watch_checked_at = $1 WHERE user_id IN (SELECT DISTINCT user_id FROM user_follows)`, [t0]);

  const dl = await pool.query(
    `INSERT INTO notifications (user_id, kind, job_id, title, body, url, dedupe)
     SELECT uj.user_id, 'deadline', j.id, j.title,
            j.company || ' · ' || CASE WHEN j.deadline < now() + interval '1 day' THEN 'closes within 24 hours' ELSE 'closes in ' || ceil(extract(epoch FROM (j.deadline - now())) / 86400)::int || ' days' END,
            '/jobs?job=' || j.id, 'deadline:' || j.id || ':' || th.d
     FROM user_jobs uj
     JOIN user_prefs p ON p.user_id = uj.user_id AND p.remind_inapp
     JOIN jobs j ON j.id = uj.job_id AND j.deadline > now() AND j.status = 'open'
     CROSS JOIN LATERAL (SELECT min(x) AS d FROM unnest(p.remind_days) x WHERE j.deadline <= now() + x * interval '1 day') th
     WHERE uj.kind = 'saved' AND th.d IS NOT NULL
     ON CONFLICT (user_id, dedupe) DO NOTHING`);
  if ((watch.rowCount ?? 0) + (dl.rowCount ?? 0)) log(`notifications: ${watch.rowCount} watchlist, ${dl.rowCount} deadline reminders`);
  await sendEmails().catch((e) => log(`email: ${(e as Error).message}`));
}

/**
 * Email delivery (optional). Needs RESEND_API_KEY + EMAIL_FROM, and only goes to users whose address is verified
 * (users.email_verified) and who opted in. There is no verification flow yet, so this stays inactive until one exists.
 */
async function sendEmails() {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM;
  if (!key || !from) return;
  const users = await pool.query(
    `SELECT u.id, u.email, json_agg(json_build_object('id', n.id, 'title', n.title, 'body', n.body, 'url', n.url) ORDER BY n.created_at) items
     FROM notifications n JOIN users u ON u.id = n.user_id JOIN user_prefs p ON p.user_id = u.id
     WHERE n.emailed_at IS NULL AND n.created_at > now() - interval '2 days' AND u.email_verified
       AND ((n.kind = 'deadline' AND p.remind_email) OR (n.kind = 'watch' AND p.watch_email))
     GROUP BY u.id, u.email LIMIT 50`);
  const site = process.env.SITE_URL ?? "";
  for (const u of users.rows) {
    const items = (u.items as { id: number; title: string; body: string; url: string }[]).slice(0, 20);
    const html = `<h2>Job Radar</h2><ul>${items.map((i) => `<li><a href="${site}${i.url}">${i.title.replace(/</g, "&lt;")}</a><br>${(i.body ?? "").replace(/</g, "&lt;")}</li>`).join("")}</ul>`;
    const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: u.email, subject: `Job Radar: ${items.length} update${items.length > 1 ? "s" : ""}`, html }) });
    if (r.ok) await pool.query(`UPDATE notifications SET emailed_at = now() WHERE id = ANY($1::bigint[])`, [items.map((i) => i.id)]);
  }
}
