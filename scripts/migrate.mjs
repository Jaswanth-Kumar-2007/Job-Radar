// Copy companies + jobs between databases, capping descriptions. Source is never modified.
// Usage: node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_SUPA1 [maxDescChars=2500]
import pg from "pg";
const [src, dst, cap = "2500"] = process.argv.slice(2);
const mk = (n) => { const u = process.env[n]; return new pg.Pool({ connectionString: u.replace(/[?&](sslmode|channel_binding|pgbouncer)=[^&]*/g, ""), ssl: /localhost/.test(u) ? undefined : { rejectUnauthorized: false }, max: 2 }); };
const A = mk(src), B = mk(dst);
const cols = async (p, t) => (await p.query("select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position", [t])).rows.map((r) => r.column_name);
// companies
{
  const cs = (await cols(A, "companies")).filter(async () => true), bs = new Set(await cols(B, "companies")), use = cs.filter((c) => bs.has(c));
  const rows = (await A.query("select * from companies")).rows;
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    await B.query(`INSERT INTO companies (${use.join(",")}) SELECT ${use.join(",")} FROM json_populate_recordset(null::companies, $1)
      ON CONFLICT (key) DO UPDATE SET ${use.filter((c) => c !== "key").map((c) => `${c}=EXCLUDED.${c}`).join(",")}`, [JSON.stringify(chunk)]);
  }
  console.log("companies", rows.length);
}
// jobs (keyset pagination on id)
const jc = await cols(A, "jobs"), jb = new Set(await cols(B, "jobs")), use = jc.filter((c) => jb.has(c));
const sel = use.map((c) => (c === "description" ? `left(description, ${Number(cap)}) AS description` : c)).join(",");
let last = "", n = 0;
for (;;) {
  const { rows } = await A.query(`SELECT ${sel} FROM jobs WHERE id > $1 AND (status='open' OR last_seen > now() - interval '30 days') ORDER BY id LIMIT 1000`, [last]);
  if (!rows.length) break;
  await B.query(`INSERT INTO jobs (${use.join(",")}) SELECT ${use.join(",")} FROM json_populate_recordset(null::jobs, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(rows)]);
  last = rows[rows.length - 1].id; n += rows.length; if (n % 10000 === 0) console.log("jobs", n);
}
console.log("jobs copied", n);
const cnt = async (p) => (await p.query("select count(*)::int n from jobs")).rows[0].n;
console.log("verify: source jobs", await cnt(A), "target jobs", await cnt(B));
await A.end(); await B.end();
