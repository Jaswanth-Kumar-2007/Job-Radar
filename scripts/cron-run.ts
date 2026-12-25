/** One scheduled pass for free hosts (GitHub Actions): fetch whatever is due, then exit. Capped by CRON_MAX_MINUTES. */
import { pool, initSchema, setMeta } from "../src/lib/db";
import { maintenance, pump, runStats, syncCompanies } from "../src/scraper/ingest";
import { runNotifications } from "../src/scraper/notify";
import { closeBrowser } from "../src/scraper/browser";

console.log(`${new Date().toISOString().slice(11, 19)} cron pass started (budget ${process.env.CRON_MAX_MINUTES ?? 45} min)`);
const stop = { stopped: false };
const timer = setTimeout(() => { console.log(`${new Date().toISOString().slice(11, 19)} time budget reached: no new companies will start, waiting up to ${process.env.DRAIN_SECONDS ?? 150}s for the ones still running`); stop.stopped = true; }, Number(process.env.CRON_MAX_MINUTES ?? 45) * 60_000);
// Parallel jobs: JOB_ROLE=main (default) also syncs the company list, cleans up, notifies and stamps "last run";
// JOB_ROLE=worker only fetches its share (ONLY_ATS / SKIP_ATS / SHARD, see ingest.ts) and exits.
const main = (process.env.JOB_ROLE ?? "main") === "main";
console.log(`role: ${main ? "main (fetch + cleanup + notifications)" : "worker (fetch only)"}; ONLY_ATS=${process.env.ONLY_ATS ?? "-"} SKIP_ATS=${process.env.SKIP_ATS ?? "-"} SHARD=${process.env.SHARD ?? "-"}`);
if (main) { await initSchema(); await syncCompanies(); }
await pump(stop, true);
if (main) {
  await maintenance().catch((e) => console.error("maintenance:", (e as Error).message)); // close expired, purge old
  await runNotifications().catch((e) => console.error("notifications:", (e as Error).message));
}
clearTimeout(timer);
if (main) await setMeta("last_cron_run", new Date().toISOString());
const min = Math.round((Date.now() - runStats.started) / 60000);
// What this job did, for the admin panel (Companies tab). One row per job and run; the panel adds the three jobs of a run together.
const runId = process.env.GITHUB_RUN_ID ?? String(Math.round(runStats.started / 1000));
const jobName = process.env.JOB_NAME ?? (main ? "main" : "worker");
await setMeta(`run:${runId}:${jobName}`, JSON.stringify({
  run: runId, job: jobName, trigger: process.env.GITHUB_EVENT_NAME ?? "manual", startedAt: new Date(runStats.started).toISOString(), finishedAt: new Date().toISOString(),
  fetched: runStats.ok, failed: runStats.failed, rateLimited: runStats.rateLimited, jobsSeen: runStats.jobs, minutes: min, stoppedByTimeBudget: stop.stopped, failures: runStats.failures, fetchedList: runStats.fetchedList,
})).catch((e) => console.error("could not save run summary:", (e as Error).message));
if (main) await pool.query(`DELETE FROM meta WHERE k LIKE 'run:%' AND updated_at < now() - interval '120 days'`).catch(() => {}); // keep about four months of history
await closeBrowser();
await pool.end();
console.log([
  "",
  "================ RUN COMPLETED ================",
  `finished at ${new Date().toISOString().slice(11, 19)} UTC after ${min} min`,
  `companies fetched ok: ${runStats.ok}  (${runStats.jobs} jobs seen)`,
  `rate-limited, will retry: ${runStats.rateLimited}`,
  `failed: ${runStats.failed}`,
  main ? "cleanup and notifications done; last run time saved" : "this job only fetches; the main job does the cleanup",
  "===============================================",
].join("\n"));
console.log("cron pass complete");
// A run where nothing worked, or most companies failed, points at a problem with the run itself (network, blocked address, database).
// Exit with an error so GitHub shows it as failed and the retry check (every 12 hours) starts another run.
const tried = runStats.ok + runStats.failed;
const broken = tried >= 5 && runStats.failed > runStats.ok;
if (broken) console.error(`RUN FAILED: ${runStats.failed} of ${tried} companies failed. A new run will be tried in about 12 hours.`);
process.exit(broken ? 1 : 0); // do not wait for abandoned in-flight requests
