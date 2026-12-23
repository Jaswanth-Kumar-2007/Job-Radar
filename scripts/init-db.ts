import { pool, SCHEMA } from "../src/lib/db";
import { syncCompanies } from "../src/scraper/ingest";
await pool.query(SCHEMA);
await syncCompanies();
console.log("schema ready");
await pool.end();
