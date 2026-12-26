/** After a scan run: writes one line to LOGBOOK.md (committed by the workflow) and saves the same facts for the admin panel (meta.last_round). */
import fs from "node:fs";
import { pool, setMeta } from "../src/lib/db";
import { currentPlan } from "../src/lib/scanPlan";

const plan = await currentPlan();
const runId = process.env.GITHUB_RUN_ID ?? "";
const parts = runId ? (await pool.query(`SELECT v FROM meta WHERE k LIKE $1`, [`run:${runId}:%`])).rows.map((r) => JSON.parse(r.v)) : [];
const sum = (k: string) => parts.reduce((n, p) => n + (Number(p[k]) || 0), 0);
const c = (await pool.query(
  `SELECT count(*) FILTER (WHERE enabled AND not_possible IS NULL)::int tracked, count(*) FILTER (WHERE enabled AND last_success >= $1)::int scanned,
          count(*) FILTER (WHERE enabled AND last_error IS NOT NULL AND not_possible IS NULL)::int issues, count(*) FILTER (WHERE enabled AND not_possible IS NOT NULL)::int not_possible FROM companies`, [plan.coverStart])).rows[0];
const jobs = (await pool.query(`SELECT count(*)::int n FROM jobs WHERE status='open'`)).rows[0].n;
const next = (await pool.query(`SELECT v FROM meta WHERE k='next_scan_at'`)).rows[0]?.v ?? plan.nextWeekStart.toISOString();
const day = (d: string | Date) => new Date(d).toISOString().slice(0, 10);
const finished = new Date().toISOString();
const last = { finishedAt: finished, week: plan.weekInCycle, pass: plan.kind, fetched: sum("fetched"), failed: sum("failed"), jobsSeen: sum("jobsSeen"), scanned: c.scanned, tracked: c.tracked, issues: c.issues, notPossible: c.not_possible, openJobs: jobs, nextScan: next, run: runId };
await setMeta("last_round", JSON.stringify(last));

const url = process.env.RUN_URL ? `[run](${process.env.RUN_URL})` : "";
const row = `| ${day(finished)} | ${plan.weekInCycle} of 4 (${plan.kind === "full" ? "full pass" : "leftover pass"}) | ${last.fetched} | ${c.scanned} of ${c.tracked} | ${c.issues} | ${c.not_possible} | ${jobs.toLocaleString("en-US")} | ${day(next)} | ${url} |`;
const head = `# Logbook\n\nWritten automatically by the "Fetch jobs" workflow after every scan run. Newest first. Times are UTC.\n\n| Finished | Round | Companies fetched in this run | Scanned this round | Issues | Not possible | Open jobs | Next scan | Run |\n|---|---|---|---|---|---|---|---|---|\n`;
const old = fs.existsSync("LOGBOOK.md") ? fs.readFileSync("LOGBOOK.md", "utf8") : head;
const i = old.indexOf("|---|");
const at = i < 0 ? old.length : old.indexOf("\n", i) + 1;
fs.writeFileSync("LOGBOOK.md", (i < 0 ? head : old.slice(0, at)) + row + "\n" + (i < 0 ? "" : old.slice(at)));
console.log(row);
await pool.end();
