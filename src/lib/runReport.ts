import { pool } from "./db";
import { adminRecipients, emailConfigured, esc, sendMail } from "./email";
import { shell } from "./userDigest";
import { siteUrl } from "./site";

const ist = (d: string | Date) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) + " IST";
const row = (a: string, b: string | number, hi = false) => `<tr><td style="padding:8px 12px;border-bottom:1px solid #eef0f6;color:#5b6478">${a}</td><td style="padding:8px 12px;border-bottom:1px solid #eef0f6;text-align:right;font-weight:700;${hi ? "color:#b3261e" : ""}">${b}</td></tr>`;

export type Round = { finishedAt: string; week: number; pass: string; fetched: number; failed: number; jobsSeen: number; scanned: number; tracked: number; issues: number; notPossible: number; openJobs: number; nextScan: string; run?: string };
export function renderRunReport(r: Round, fails: { name: string; ats: string; e: string }[], runUrl?: string) {
  const body = `<tr><td style="background:#fff;border:1px solid #e3e6ef;border-radius:10px"><table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">
    ${row("Finished", ist(r.finishedAt))}${row("Round", `week ${r.week} of 4 (${r.pass === "full" ? "full pass" : "leftover pass"})`)}
    ${row("Companies fetched in this run", r.fetched)}${row("Companies that failed in this run", r.failed, r.failed > 0)}${row("Jobs seen in this run", r.jobsSeen.toLocaleString("en-IN"))}
    ${row("Scanned this round", `${r.scanned} of ${r.tracked}`)}${row("Companies with an issue", r.issues, r.issues > 0)}${row("Marked not possible", r.notPossible)}
    ${row("Open jobs in the database", r.openJobs.toLocaleString("en-IN"))}${row("Next scan", ist(r.nextScan))}</table></td></tr>
    ${fails.length ? `<tr><td style="padding:16px 0 6px;font-weight:700">Companies with an issue (first ${fails.length})</td></tr><tr><td style="background:#fff;border:1px solid #e3e6ef;border-radius:10px;padding:8px 12px;font-size:13px">${fails.map((f) => `<div style="padding:4px 0"><b>${esc(f.name)}</b> <span style="color:#889">(${esc(f.ats)})</span><br><span style="color:#b3261e">${esc(f.e)}</span></div>`).join("")}</td></tr>` : ""}`;
  return shell("Scan round report", `The weekly scan round has finished.${runUrl ? ` <a href="${esc(runUrl)}">Open the GitHub run</a>.` : ""}`, body, `<a href="${esc(siteUrl())}/admin">Open the admin panel</a> · times in India time (IST)`);
}

/** Email for the site owner after a scan round: what was fetched, how many jobs, what failed, when the next scan is. Reads meta.last_round written by scripts/logbook.ts. */
export async function sendRunReport(): Promise<{ ok: boolean; message: string }> {
  if (!emailConfigured()) return { ok: false, message: "RESEND_API_KEY is not set." };
  const to = adminRecipients();
  if (!to.length) return { ok: false, message: "ADMIN_ALERT_EMAIL is not set." };
  const raw = (await pool.query(`SELECT v FROM meta WHERE k='last_round'`)).rows[0]?.v;
  if (!raw) return { ok: false, message: "No finished round recorded yet." };
  const r = JSON.parse(raw) as Round;
  const fails = (await pool.query(`SELECT name, ats, left(last_error, 110) e FROM companies WHERE enabled AND not_possible IS NULL AND last_error IS NOT NULL ORDER BY tier, name LIMIT 12`)).rows as { name: string; ats: string; e: string }[];
  const runUrl = process.env.RUN_URL;
  const html = renderRunReport(r, fails, runUrl);
  const s = await sendMail(to, `Job Radar scan done: ${r.fetched} companies, ${r.jobsSeen.toLocaleString("en-IN")} jobs${r.issues ? `, ${r.issues} issues` : ""}`, html);
  return { ok: s.ok, message: s.ok ? `Sent to ${to.join(", ")}.` : (s.error ?? "Send failed") };
}
