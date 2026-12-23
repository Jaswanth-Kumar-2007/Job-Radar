// Debug one company end-to-end: npm run try -- google
import { pool, SCHEMA } from "../src/lib/db";
import { processCompany, syncCompanies } from "../src/scraper/ingest";
import { closeBrowser } from "../src/scraper/browser";

await pool.query(SCHEMA); await syncCompanies();
for (const key of process.argv.slice(2)) {
  const { rows } = await pool.query(`SELECT key,name,slug,ats,categories,config,job_count,consecutive_failures FROM companies WHERE key=$1`, [key]);
  if (!rows[0]) { console.log("unknown company key:", key); continue; }
  const t = Date.now(); const ok = await processCompany(rows[0]);
  const s = (await pool.query(`SELECT count(*)::int n, count(description)::int with_desc, count(deadline)::int with_deadline, min(title) sample FROM jobs WHERE company_key=$1 AND status='open'`, [key])).rows[0];
  console.log(key, ok ? "OK" : "FAILED", `${((Date.now() - t) / 1000).toFixed(1)}s`, s);
}
await closeBrowser(); await pool.end();
