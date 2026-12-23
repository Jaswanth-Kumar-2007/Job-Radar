// Long-running background worker: refreshes every company hourly, retries failures after 5 minutes (then backs off),
// quarantines broken boards, enriches company descriptions. Safe to run as several replicas.
import { pool, SCHEMA } from "../src/lib/db";
import { pump, syncCompanies } from "../src/scraper/ingest";
import { runNotifications } from "../src/scraper/notify";
import { enrichBatch } from "../src/scraper/enrich";
import { closeBrowser } from "../src/scraper/browser";
import { sleep } from "../src/scraper/http";

const stop = { stopped: false };
const shutdown = (sig: string) => { console.log(`${sig}: finishing in-flight work, then exiting`); stop.stopped = true; };
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("unhandledRejection", (e) => console.error("unhandledRejection:", e));
process.on("uncaughtException", (e) => console.error("uncaughtException:", e));

// Wait for the database (it may still be starting when the worker boots in Docker/hosting).
for (let delay = 1000; !stop.stopped; delay = Math.min(delay * 2, 30_000)) {
  try { await pool.query(SCHEMA); await syncCompanies(); break; }
  catch (e) { console.error(`database not ready (${(e as Error).message}); retrying in ${delay / 1000}s`); await sleep(delay); }
}

const enrichTimer = setInterval(() => { enrichBatch(25).catch(() => {}); }, 2 * 60_000);
const notifyTimer = setInterval(() => { runNotifications().catch((e) => console.error("notify:", e.message)); }, 10 * 60_000);
console.log("worker started: hourly refresh, 5-minute retry on failure");
await pump(stop);
clearInterval(enrichTimer); clearInterval(notifyTimer);
await closeBrowser();
await pool.end().catch(() => {});
console.log("worker stopped");
