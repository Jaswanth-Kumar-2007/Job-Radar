// Idempotent: classify existing jobs (employment type, work mode, disclosed salary, dedupe key, content hash).
import { pool, SCHEMA } from "../src/lib/db";
import { contentHash, dedupeKey, detectEmployment, detectWorkMode, extractSalary } from "../src/lib/classify";

await pool.query(SCHEMA);
await pool.query(`UPDATE companies c SET first_scraped_at = (SELECT min(first_seen) FROM jobs j WHERE j.company_key=c.key) WHERE first_scraped_at IS NULL`);
let total = 0, withSalary = 0;
for (;;) {
  const { rows } = await pool.query(`SELECT id, company_key, title, location, remote, description, deadline FROM jobs WHERE content_hash IS NULL ORDER BY id LIMIT 1500`);
  if (!rows.length) break;
  const payload = rows.map((r) => { const s = extractSalary(r.description); if (s) withSalary++;
    return { id: r.id, e: detectEmployment(r.title, r.description), w: detectWorkMode(r.title, r.location, r.description, r.remote), smin: s?.min ?? null, smax: s?.max ?? null, scur: s?.currency ?? null, sper: s?.period ?? null,
      h: contentHash(r.title, r.location, r.deadline), d: dedupeKey(r.company_key, r.title, r.location) }; });
  await pool.query(`UPDATE jobs j SET employment_type=v.e, work_mode=v.w, salary_min=v.smin, salary_max=v.smax, salary_currency=v.scur, salary_period=v.sper, content_hash=v.h, dedupe_key=v.d
    FROM jsonb_to_recordset($1::jsonb) AS v(id text, e text, w text, smin numeric, smax numeric, scur text, sper text, h text, d text) WHERE j.id=v.id`, [JSON.stringify(payload)]);
  total += rows.length; process.stdout.write(`\rclassified ${total} (salary disclosed: ${withSalary})`);
}
console.log();
await pool.end();
