// Last step of a scan round (ingest.yml, after the logbook): sends the emails. Safe to re-run; the weekly ones go out at most once per 6 days.
//  1. run report to the site owner (what was fetched, how many jobs, what failed)
//  2. the report for the companies and skills the admin chose (Admin, Weekly report)
//  3. (only when USER_EMAILS=on, off by default) the weekly job email to each user (their companies, stack, deadlines), only to confirmed login addresses
import { pool, initSchema } from "../src/lib/db";
import { sendRunReport } from "../src/lib/runReport";
import { sendWeeklyReport } from "../src/lib/weeklyReport";
import { sendUserDigests } from "../src/lib/userDigest";

await initSchema();
const a = await sendRunReport().catch((e) => ({ ok: false, message: (e as Error).message }));
console.log(`run report: ${a.ok ? "sent" : "not sent"} - ${a.message}`);
const b = await sendWeeklyReport(false).catch((e) => ({ ok: false, message: (e as Error).message }));
console.log(`admin company report: ${b.ok ? "ok" : "not sent"} - ${b.message}`);
const c = process.env.USER_EMAILS !== "on" ? { sent: 0, skipped: 0, failed: 0, off: true } : await sendUserDigests().catch((e) => ({ sent: 0, skipped: 0, failed: 1, error: (e as Error).message }));
console.log(`user emails: ${JSON.stringify(c)}`);
await pool.end();
// A red (warning) step in the GitHub run when the scan report was not sent, so it is not silent.
if (!a.ok) { console.error("The scan report email was NOT sent: " + a.message); process.exit(1); }
