import { pool, setMeta } from "./db";
import { adminRecipients, emailConfigured, esc, sendMail } from "./email";

/** What the admin chose in the "Weekly report" tab. Stored in meta.weekly_report. */
export type ReportSettings = { enabled: boolean; to: string[]; companies: string[]; skills: string[]; lastSentAt?: string | null };

const clean = (xs: unknown, max: number) => [...new Set((Array.isArray(xs) ? xs : []).map((x) => String(x).trim()).filter(Boolean))].slice(0, max);
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/** Recipient default: WEEKLY_REPORT_TO (comma separated), else ADMIN_ALERT_EMAIL. */
export const defaultRecipients = () => (process.env.WEEKLY_REPORT_TO ?? "").split(",").map((x) => x.trim()).filter(Boolean).concat(process.env.WEEKLY_REPORT_TO ? [] : adminRecipients());

export async function loadSettings(): Promise<ReportSettings> {
  const raw = (await pool.query(`SELECT v FROM meta WHERE k='weekly_report'`).catch(() => ({ rows: [] as { v: string }[] }))).rows[0]?.v;
  let s: Partial<ReportSettings> = {};
  try { s = raw ? JSON.parse(raw) : {}; } catch { /* keep defaults */ }
  return { enabled: s.enabled ?? true, to: clean(s.to, 5).filter(isEmail).length ? clean(s.to, 5).filter(isEmail) : defaultRecipients(), companies: clean(s.companies, 200), skills: clean(s.skills, 40), lastSentAt: s.lastSentAt ?? null };
}
export async function saveSettings(s: Partial<ReportSettings>): Promise<ReportSettings> {
  const cur = await loadSettings();
  const next: ReportSettings = {
    enabled: s.enabled ?? cur.enabled, to: s.to ? clean(s.to, 5).filter(isEmail) : cur.to,
    companies: s.companies ? clean(s.companies, 200) : cur.companies, skills: s.skills ? clean(s.skills, 40) : cur.skills, lastSentAt: cur.lastSentAt,
  };
  await setMeta("weekly_report", JSON.stringify(next));
  return next;
}

type Row = { id: string; title: string; company: string; company_key: string; location: string | null; url: string; first_seen: Date; skills: string[]; description: string | null };

/** Finds the jobs first seen in the last `days` days for the chosen companies, then keeps those that mention at least one chosen skill. */
export async function buildReport(s: ReportSettings, days = 8) {
  if (!s.companies.length) return { html: "", jobs: 0, companies: 0, skip: "No companies chosen yet." };
  const rows = (await pool.query(
    `SELECT id, title, company, company_key, location, url, first_seen, skills, description FROM jobs
     WHERE status = 'open' AND company_key = ANY($1::text[]) AND first_seen > now() - ($2::int * interval '1 day')
     ORDER BY company, first_seen DESC LIMIT 1500`, [s.companies, days])).rows as Row[];
  const want = s.skills.map((x) => x.toLowerCase());
  // a skill matches when the job's extracted skills list has it; longer names also match the title and description (short ones like "Go" or "R" would match inside other words)
  const hit = (j: Row) => want.filter((k) => j.skills.some((x) => x.toLowerCase() === k) || (k.length > 3 && `${j.title} ${j.description ?? ""}`.toLowerCase().includes(k)));
  const matched = rows.map((j) => ({ j, m: want.length ? hit(j) : [] })).filter((x) => !want.length || x.m.length);
  const site = process.env.SITE_URL ?? "";
  const by = new Map<string, typeof matched>();
  for (const x of matched) (by.get(x.j.company) ?? by.set(x.j.company, []).get(x.j.company)!).push(x);
  const noneFor = (await pool.query(`SELECT name FROM companies WHERE key = ANY($1::text[]) ORDER BY name`, [s.companies])).rows.map((r) => r.name as string).filter((n) => !by.has(n));
  const sections = [...by.entries()].map(([co, xs]) => `<h3 style="margin:18px 0 6px">${esc(co)} <span style="color:#667;font-weight:400">(${xs.length})</span></h3><ul style="padding-left:18px">${xs.slice(0, 25).map(({ j, m }) =>
    `<li style="margin:6px 0"><a href="${esc(j.url)}">${esc(j.title)}</a>${j.location ? ` <span style="color:#667">· ${esc(j.location)}</span>` : ""}${m.length ? `<br><span style="color:#2b6b45">Skills matched: ${m.map(esc).join(", ")}</span>` : ""}</li>`).join("")}</ul>${xs.length > 25 ? `<p style="color:#667">and ${xs.length - 25} more</p>` : ""}`).join("");
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px"><h2>Job Radar weekly report</h2>
    <p style="color:#445">New jobs from your ${s.companies.length} chosen companies in the last ${days} days${want.length ? `, matching: <b>${s.skills.map(esc).join(", ")}</b>` : ""}.</p>
    ${sections || "<p>No new matching jobs this week.</p>"}
    ${noneFor.length ? `<p style="color:#667;font-size:13px">No new matching jobs: ${noneFor.map(esc).join(", ")}</p>` : ""}
    <p style="color:#889;font-size:12px">${site ? `<a href="${esc(site)}/admin">Change companies and skills in the admin panel</a>` : "Change companies and skills in the admin panel (Weekly report tab)."}</p></div>`;
  return { html, jobs: matched.length, companies: by.size, skip: null as string | null };
}

/** Sends the report. Unless `force`, it sends once per 6 days so re-running the workflow cannot spam. */
export async function sendWeeklyReport(force = false): Promise<{ ok: boolean; message: string }> {
  const s = await loadSettings();
  if (!force && !s.enabled) return { ok: true, message: "Weekly report is switched off." };
  if (!emailConfigured()) return { ok: false, message: "RESEND_API_KEY is not set." };
  if (!s.to.length) return { ok: false, message: "No recipient set." };
  if (!force && s.lastSentAt && Date.now() - +new Date(s.lastSentAt) < 6 * 86400_000) return { ok: true, message: "Already sent this week." };
  const r = await buildReport(s);
  if (r.skip) return { ok: false, message: r.skip };
  const send = await sendMail(s.to, `Job Radar: ${r.jobs} new job${r.jobs === 1 ? "" : "s"} this week`, r.html);
  if (!send.ok) return { ok: false, message: send.error ?? "Send failed" };
  await saveSettings({}); // keep settings, then stamp the time
  await setMeta("weekly_report", JSON.stringify({ ...(await loadSettings()), lastSentAt: new Date().toISOString() }));
  return { ok: true, message: `Sent ${r.jobs} jobs from ${r.companies} companies to ${s.to.join(", ")}.` };
}
