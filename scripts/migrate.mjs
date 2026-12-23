// Copy companies + jobs between databases, capping descriptions. The source is never modified.
// Portable SQL only (multi-row INSERT ... ON CONFLICT), so it works on Postgres, Supabase, Neon and TiDB.
// Usage: node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_TIDB1 [maxDescChars=1200]
// Safe to re-run: existing jobs are skipped, companies are updated.
// MIGRATE_SINCE_HOURS=N: incremental mirror. Only jobs seen in the last N hours are read, and they overwrite existing rows (keeps a standby fresh).
import pg from "pg";
const [src, dst, cap = "1200"] = process.argv.slice(2);
const mk = (n) => { const u = process.env[n]; if (!u) throw new Error(`${n} is not set in .env`); return new pg.Pool({ connectionString: (() => { try { const x = new URL(u); for (const k of ["sslmode", "channel_binding", "pgbouncer"]) x.searchParams.delete(k); return x.toString(); } catch { return u; } })(), ssl: /localhost|127\.0\.0\.1/.test(u) ? undefined : { rejectUnauthorized: false }, max: 6, statement_timeout: 120000 }); };
const A = mk(src), B = mk(dst);
const cols = async (p, t) => (await p.query("select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position", [t])).rows.map((r) => r.column_name);
const CONC = Number(process.env.MIGRATE_CONCURRENCY ?? 5);
const SINCE = Number(process.env.MIGRATE_SINCE_HOURS ?? 0);

/** INSERT a batch of rows with one multi-row statement. */
async function insertRows(table, use, rows, conflict) {
  if (!rows.length) return;
  const params = [], tuples = rows.map((r) => `(${use.map((c) => { let v = r[c]; if (v !== null && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v)) v = JSON.stringify(v); params.push(v); return `$${params.length}`; }).join(",")})`);
  await B.query(`INSERT INTO ${table} (${use.join(",")}) VALUES ${tuples.join(",")} ${conflict}`, params);
}
async function inParallel(tasks) { // run up to CONC at once
  const running = new Set();
  for (const t of tasks) { const p = t().finally(() => running.delete(p)); running.add(p); if (running.size >= CONC) await Promise.race(running); }
  await Promise.all(running);
}

// companies
{
  const bs = new Set(await cols(B, "companies")), use = (await cols(A, "companies")).filter((c) => bs.has(c));
  const rows = (await A.query("select * from companies")).rows;
  const upd = use.filter((c) => c !== "key").map((c) => `${c}=EXCLUDED.${c}`).join(",");
  const tasks = []; for (let i = 0; i < rows.length; i += 100) { const chunk = rows.slice(i, i + 100); tasks.push(() => insertRows("companies", use, chunk, `ON CONFLICT (key) DO UPDATE SET ${upd}`)); }
  await inParallel(tasks);
  console.log("companies", rows.length);
}

// jobs (keyset pagination on id; each page is inserted in small parallel batches)
const bj = new Set(await cols(B, "jobs")), use = (await cols(A, "jobs")).filter((c) => bj.has(c));
const sel = use.map((c) => (c === "description" ? `left(description, ${Number(cap)}) AS description` : c)).join(",");
let last = "", n = 0;
for (;;) {
  const { rows } = await A.query(`SELECT ${sel} FROM jobs WHERE id > $1 AND (status='open' OR last_seen > now() - interval '30 days') ${SINCE ? `AND (last_seen > now() - interval '${SINCE} hours' OR first_seen > now() - interval '${SINCE} hours')` : ""} ORDER BY id LIMIT 1000`, [last]);
  if (!rows.length) break;
  const tasks = []; for (let i = 0; i < rows.length; i += 60) { const chunk = rows.slice(i, i + 60); tasks.push(() => insertRows("jobs", use, chunk, SINCE ? `ON CONFLICT (id) DO UPDATE SET ${use.filter((c) => c !== "id").map((c) => `${c}=EXCLUDED.${c}`).join(",")}` : "ON CONFLICT (id) DO NOTHING")); }
  await inParallel(tasks);
  last = rows[rows.length - 1].id; n += rows.length; if (n % 5000 === 0) console.log("jobs", n);
}
console.log("jobs copied", n);
const cnt = async (p) => (await p.query("select count(*)::int n from jobs")).rows[0].n;
console.log("verify: source jobs", await cnt(A), "target jobs", await cnt(B));
await A.end(); await B.end();
