import { pool, initSchema } from "../src/lib/db";
import { syncCompanies } from "../src/scraper/ingest";
await initSchema();
await syncCompanies();
console.log("schema ready");
await pool.end();
