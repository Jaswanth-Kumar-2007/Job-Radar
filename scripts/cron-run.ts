/** One scheduled pass for free hosts (GitHub Actions): fetch whatever is due, then exit. Capped by CRON_MAX_MINUTES. */
import { pool, initSchema, setMeta } from "../src/lib/db";
import { maintenance, pump, syncCompanies } from "../src/scraper/ingest";
import { runNotifications } from "../src/scraper/notify";
import { closeBrowser } from "../src/scraper/browser";

const stop = { stopped: false };
const timer = setTimeout(() => { console.log("time budget reached, finishing in-flight companies"); stop.stopped = true; }, Number(process.env.CRON_MAX_MINUTES ?? 45) * 60_000);
await initSchema();
await syncCompanies();
await pump(stop, true);
await maintenance().catch((e) => console.error("maintenance:", (e as Error).message)); // close expired, purge old
await runNotifications().catch((e) => console.error("notifications:", (e as Error).message));
clearTimeout(timer);
await setMeta("last_cron_run", new Date().toISOString());
await closeBrowser();
await pool.end();
console.log("cron pass complete");
process.exit(0); // do not wait for abandoned in-flight requests
