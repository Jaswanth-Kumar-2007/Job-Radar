// One-off/idempotent: compute skills + level for existing jobs, derive company websites, re-queue description enrichment.
import { pool, SCHEMA } from "../src/lib/db";
import { detectLevel, extractSkills } from "../src/lib/skills";
import { companySite } from "../src/scraper/ingest";

await pool.query(SCHEMA);
let total = 0;
for (;;) {
  const { rows } = await pool.query(`SELECT id, title, description FROM jobs WHERE level IS NULL LIMIT 2000`);
  if (!rows.length) break;
  const payload = rows.map((r) => ({ id: r.id, s: extractSkills(`${r.title}\n${r.description ?? ""}`), l: detectLevel(r.title, r.description) }));
  await pool.query(`UPDATE jobs j SET skills = ARRAY(SELECT jsonb_array_elements_text(v.s)), level = v.l FROM jsonb_to_recordset($1::jsonb) AS v(id text, s jsonb, l text) WHERE j.id = v.id`, [JSON.stringify(payload)]);
  total += rows.length; process.stdout.write(`\rskills/level: ${total}`);
}
console.log();
const urls = await pool.query(`SELECT company_key, url FROM (SELECT company_key, url, row_number() OVER (PARTITION BY company_key) rn FROM jobs WHERE company_key IN (SELECT key FROM companies WHERE website IS NULL)) t WHERE rn <= 10`);
const seen = new Map<string, string>();
for (const r of urls.rows) if (!seen.has(r.company_key)) { const s = companySite(r.url); if (s) seen.set(r.company_key, s); }
for (const [k, w] of seen) await pool.query(`UPDATE companies SET website=$2 WHERE key=$1 AND website IS NULL`, [k, w]);
console.log(`websites derived: ${seen.size}`);
await pool.query(`UPDATE companies SET enrich_attempted = NULL WHERE description IS NULL`);
await pool.end();
