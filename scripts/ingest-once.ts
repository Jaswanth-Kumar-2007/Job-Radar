import { pool, SCHEMA } from "../src/lib/db";
import { ingestAllNow, syncCompanies } from "../src/scraper/ingest";
import { enrichBatch } from "../src/scraper/enrich";
import { closeBrowser } from "../src/scraper/browser";

await pool.query(SCHEMA);
await syncCompanies();
await ingestAllNow();
let n = 0; for (let i = 0; i < 20; i++) { const k = await enrichBatch(10); n += k; if (!k) break; }
console.log(`enriched ${n} company descriptions`);
await closeBrowser();
await pool.end();
