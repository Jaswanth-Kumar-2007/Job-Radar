/** One scheduled pass for free hosts (GitHub Actions): fetch whatever is due, then exit. Capped by CRON_MAX_MINUTES. */
import { pool, initSchema, setMeta } from "../src/lib/db";
import { maintenance, pump, runStats, syncCompanies } from "../src/scraper/ingest";
import { runNotifications } from "../src/scraper/notify";
import { closeBrowser } from "../src/scraper/browser";

console.log(`${new Date().toISOString().slice(11, 19)} cron pass started (budget ${process.env.CRON_MAX_MINUTES ?? 45} min)`);
const stop = { stopped: false };
const timer = setTimeout(() => { console.log(`${new Date().toISOString().slice(11, 19)} time budget reached: no new companies will start, waiting up to ${process.env.DRAIN_SECONDS ?? 150}s for the ones still running`); stop.stopped = true; }, Number(process.env.CRON_MAX_MINUTES ?? 45) * 60_000);
await initSchema();
await syncCompanies();
await pump(stop, true);
await maintenance().catch((e) => console.error("maintenance:", (e as Error).message)); // close expired, purge old
await runNotifications().catch((e) => console.error("notifications:", (e as Error).message));
clearTimeout(timer);
await setMeta("last_cron_run", new Date().toISOString());
await closeBrowser();
await pool.end();
const min = Math.round((Date.now() - runStats.started) / 60000);
console.log([
  "",
  "================ RUN COMPLETED ================",
  `finished at ${new Date().toISOString().slice(11, 19)} UTC after ${min} min`,
  `companies fetched ok: ${runStats.ok}  (${runStats.jobs} jobs seen)`,
  `rate-limited, will retry: ${runStats.rateLimited}`,
  `failed: ${runStats.failed}`,
  "cleanup and notifications done; last run time saved",
  "===============================================",
].join("\n"));
console.log("cron pass complete");
process.exit(0); // do not wait for abandoned in-flight requests
