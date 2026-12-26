import { pool } from "./db";
import { matchAlerts } from "./alerts";
import { emailConfigured, esc, sendMail } from "./email";
import { makeVerifyToken } from "./verify";
import { siteUrl } from "./site";

const IST = { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" } as const;
const fmtDate = (d: Date | string) => new Date(d).toLocaleDateString("en-IN", IST);

type Card = { title: string; sub: string; url: string; tag?: string; chips?: string[]; note?: string };

/** One alert-style card, the same look as the alerts in the website. */
const card = (c: Card) => `<tr><td style="padding:0 0 10px"><table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e6ef;border-radius:10px;background:#fff"><tr><td style="padding:12px 14px">
  ${c.tag ? `<span style="display:inline-block;font-size:11px;font-weight:700;color:#fff;background:${c.tag === "Deadline" ? "#d9892b" : c.tag === "Followed" ? "#3b2d7a" : "#1f8a5b"};border-radius:999px;padding:2px 8px;margin-bottom:6px">${esc(c.tag)}</span><br>` : ""}
  <a href="${esc(c.url)}" style="font-size:16px;font-weight:700;color:#1f2a44;text-decoration:none">${esc(c.title)}</a><br>
  <span style="font-size:13px;color:#5b6478">${esc(c.sub)}</span>
  ${c.note ? `<br><span style="font-size:13px;color:#a0620f">${esc(c.note)}</span>` : ""}
  ${c.chips?.length ? `<div style="margin-top:6px">${c.chips.slice(0, 6).map((s) => `<span style="display:inline-block;font-size:12px;background:#eef0f8;color:#3b2d7a;border-radius:6px;padding:2px 7px;margin:0 4px 4px 0">${esc(s)}</span>`).join("")}</div>` : ""}
  </td></tr></table></td></tr>`;

const shell = (title: string, intro: string, body: string, foot: string) => `<!doctype html><html><body style="margin:0;background:#f6f7fb;font-family:Segoe UI,Arial,sans-serif;color:#1f2a44">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table width="620" cellpadding="0" cellspacing="0" style="max-width:620px">
<tr><td style="background:#3b2d7a;border-radius:12px 12px 0 0;padding:18px 20px;color:#fff;font-size:20px;font-weight:700">Job Radar<div style="font-size:13px;font-weight:400;opacity:.85;margin-top:2px">${esc(title)}</div></td></tr>
<tr><td style="padding:16px 4px 6px;font-size:14px;color:#445">${intro}</td></tr>
<tr><td><table width="100%" cellpadding="0" cellspacing="0">${body}</table></td></tr>
<tr><td style="padding:14px 4px;font-size:12px;color:#889">${foot}</td></tr></table></td></tr></table></body></html>`;
export { shell, card };

/**
 * The weekly email for users: jobs matching the companies and skills/roles they picked in their profile (the same matches as the alerts in the website),
 * plus saved-job deadline reminders and followed-company news. Goes to the login address once it is confirmed (users.email_verified) and the weekly
 * email is on (user_prefs.watch_email). At most one per 6 days. A footer link switches it off in one click.
 */
export async function sendUserDigests(max = 80): Promise<{ sent: number; skipped: number; failed: number }> {
  if (!emailConfigured()) return { sent: 0, skipped: 0, failed: 0 };
  const users = (await pool.query(
    `SELECT u.id, u.email, u.name, p.companies, p.skills, p.roles FROM users u JOIN user_prefs p ON p.user_id = u.id
     WHERE u.email_verified AND p.watch_email AND (p.digest_sent_at IS NULL OR p.digest_sent_at < now() - interval '6 days')
     ORDER BY p.digest_sent_at NULLS FIRST LIMIT $1`, [max])).rows as { id: number; email: string; name: string | null; companies: string[]; skills: string[]; roles: string[] }[];
  const site = siteUrl();
  let sent = 0, skipped = 0, failed = 0;
  for (const u of users) {
    const since = new Date(Date.now() - 8 * 86400_000);
    const m = await matchAlerts(u.id, true, 15, since).catch(() => ({ jobs: [], unread: 0, configured: false }));
    const notes = (await pool.query(`SELECT id, kind, title, body, url FROM notifications WHERE user_id=$1 AND emailed_at IS NULL AND created_at > now() - interval '8 days' ORDER BY created_at DESC LIMIT 15`, [u.id])).rows as { id: number; kind: string; title: string; body: string | null; url: string | null }[];
    const listed = new Set(m.jobs.map((j) => j.id as string));
    const cards: string[] = [
      ...m.jobs.map((j) => card({ tag: "New match", title: j.title as string, sub: `${j.company.name}${j.location ? " · " + j.location : ""}`, url: `${site}/jobs/${encodeURIComponent(j.id as string)}`, chips: (j.skills as string[]) ?? [], note: j.deadline ? `Closes ${fmtDate(j.deadline as string)}` : undefined })),
      ...notes.map((n) => card({ tag: n.kind === "deadline" ? "Deadline" : "Followed", title: n.title, sub: n.body ?? "", url: `${site}${n.url ?? "/jobs"}` })),
    ];
    if (!cards.length) { skipped++; continue; }
    const unsub = `${site}/api/me/unsubscribe?t=${encodeURIComponent(makeVerifyToken(u.id, u.email, 60, "unsub"))}`;
    const picks = [u.companies.length ? `<b>Your companies:</b> ${u.companies.length} chosen` : "", u.skills.length ? `<b>Your stack:</b> ${u.skills.slice(0, 8).map(esc).join(", ")}` : "", u.roles.length ? `<b>Roles:</b> ${u.roles.slice(0, 5).map(esc).join(", ")}` : ""].filter(Boolean).join(" &nbsp;·&nbsp; ");
    const html = shell(`Your weekly job update · ${fmtDate(new Date())}`, `Hi${u.name ? " " + esc(u.name.split(" ")[0]) : ""}, ${cards.length} new thing${cards.length === 1 ? "" : "s"} for you this week.<br><span style="font-size:13px;color:#667">${picks}</span>`, cards.join(""),
      `You get this because ${esc(u.email)} is your Job Radar login. <a href="${esc(site)}/profile">Change companies, skills and email settings</a> · <a href="${esc(unsub)}">Stop these emails</a>`);
    const r = await sendMail(u.email, `Job Radar: ${cards.length} new for you this week`, html);
    if (r.ok) {
      sent++;
      await pool.query(`UPDATE user_prefs SET digest_sent_at = now(), alerts_seen_at = alerts_seen_at WHERE user_id = $1`, [u.id]);
      if (notes.length) await pool.query(`UPDATE notifications SET emailed_at = now() WHERE id = ANY($1::bigint[])`, [notes.map((n) => n.id)]);
    } else { failed++; console.error(`digest to user ${u.id}: ${r.error}`); }
    void listed;
    await new Promise((r) => setTimeout(r, 700)); // stay under Resend's rate limit
  }
  return { sent, skipped, failed };
}
