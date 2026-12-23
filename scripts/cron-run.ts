/** One scheduled pass for free hosts (GitHub Actions): fetch whatever is due, then exit. Capped by CRON_MAX_MINUTES. */
import { pool, SCHEMA } from "../src/lib/db";
import { pump, syncCompanies } from "../src/scraper/ingest";
import { runNotifications } from "../src/scraper/notify";
import { closeBrowser } from "../src/scraper/browser";

const stop = { stopped: false };
const timer = setTimeout(() => { console.log("time budget reached, finishing in-flight companies"); stop.stopped = true; }, Number(process.env.CRON_MAX_MINUTES ?? 45) * 60_000);
await pool.query(SCHEMA);
await syncCompanies();
await pump(stop, true);
await runNotifications().catch((e) => console.error("notifications:", (e as Error).message));
clearTimeout(timer);
await closeBrowser();
await pool.end();
console.log("cron pass complete");
