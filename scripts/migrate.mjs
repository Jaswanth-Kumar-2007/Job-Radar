// Copy companies + jobs between databases, capping descriptions. The source is never modified.
// Portable SQL only (multi-row INSERT ... ON CONFLICT), so it works on Postgres, Supabase, Neon and TiDB.
// Usage: node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_TIDB1 [maxDescChars=1200]
// Safe to re-run: companies are updated, and a final step makes the jobs match the source (see "make the target match" below).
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
  // Companies the source no longer has (renamed keys, old data) are removed from the target together with their jobs. Without this, an old row
  // with the same ats+slug but another key makes the copy fail on the unique (ats, slug) index. Same safety as for jobs: never wipe over half
  // of the target unless MIGRATE_FORCE_DELETE is set.
  {
    const keep = new Set(rows.map((r) => r.key));
    const old = (await B.query("select key from companies")).rows.map((r) => r.key);
    const stale = old.filter((k) => !keep.has(k));
    if (stale.length && !rows.length) console.error("source has no companies: not removing anything from the target");
    else if (stale.length > old.length * 0.5 && !process.env.MIGRATE_FORCE_DELETE) { console.error(`NOT removing ${stale.length} of ${old.length} old companies on the target: set MIGRATE_FORCE_DELETE=1 if it is really intended.`); process.exit(1); }
    else for (let i = 0; i < stale.length; i += 200) {
      const ks = stale.slice(i, i + 200), ph = ks.map((_, j) => `$${j + 1}`).join(",");
      await B.query(`DELETE FROM job_sources WHERE job_id IN (SELECT id FROM jobs WHERE company_key IN (${ph}))`, ks);
      await B.query(`DELETE FROM jobs WHERE company_key IN (${ph})`, ks);
      await B.query(`DELETE FROM companies WHERE key IN (${ph})`, ks);
    }
    if (stale.length) console.log("old companies removed from the target", stale.length);
  }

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

// ---- make the target match the source -------------------------------------------------------------------------------------------
// The time window above only sees jobs that were seen or found recently. It misses three things, so a standby that only did that drifted:
//  - a job that was CLOSED keeps its old last_seen, so it stayed "open" on the standby forever;
//  - a job DELETED on the source (cleanup, age limit, admin) was never removed from the standby;
//  - a job that a failed earlier copy did not bring over was never retried once it was outside the window.
// So compare ids and statuses on both sides and fix the difference. The same filter as the copy decides which jobs belong on the standby.
const WANTED = "status='open' OR last_seen > now() - interval '30 days'";
const want = new Map((await A.query(`SELECT id, status FROM jobs WHERE ${WANTED}`)).rows.map((r) => [r.id, r.status]));
const have = new Map((await B.query("SELECT id, status FROM jobs")).rows.map((r) => [r.id, r.status]));
const missing = [...want.keys()].filter((id) => !have.has(id));
const changed = [...want].filter(([id, st]) => have.has(id) && have.get(id) !== st).map(([id]) => id);
const gone = [...have.keys()].filter((id) => !want.has(id));
console.log(`compare: ${want.size} jobs belong on the target, it has ${have.size}: ${missing.length} missing, ${changed.length} with another status, ${gone.length} to remove`);
const chunks = (a, size) => { const out = []; for (let i = 0; i < a.length; i += size) out.push(a.slice(i, i + size)); return out; };
const inList = (ids) => ids.map((_, i) => `$${i + 1}`).join(",");

const fix = [...missing, ...changed];
await inParallel(chunks(fix, 200).map((ids) => async () => {
  const { rows } = await A.query(`SELECT ${sel} FROM jobs WHERE id IN (${inList(ids)})`, ids);
  for (const part of chunks(rows, 60)) await insertRows("jobs", use, part, `ON CONFLICT (id) DO UPDATE SET ${use.filter((c) => c !== "id").map((c) => `${c}=EXCLUDED.${c}`).join(",")}`);
}));

// Never wipe the target because of a bad read: an empty source, or one that would remove more than half of the target, stops here.
let refused = false;
if (!gone.length) { /* nothing to remove */ }
else if (!want.size || (gone.length > have.size * 0.5 && !process.env.MIGRATE_FORCE_DELETE)) { refused = true; console.error(`NOT removing ${gone.length} of ${have.size} jobs: that looks like a bad read of the source. Set MIGRATE_FORCE_DELETE=1 if it is really intended.`); }
else await inParallel(chunks(gone, 300).map((ids) => async () => {
  await B.query(`DELETE FROM job_sources WHERE job_id IN (${inList(ids)})`, ids);
  await B.query(`DELETE FROM jobs WHERE id IN (${inList(ids)})`, ids);
}));

// Other sources of the same opening. The job list shows "listed on N sites" and the job page lists them, so they belong on the standby too.
{
  const bs = new Set(await cols(B, "job_sources")), jsUse = (await cols(A, "job_sources")).filter((c) => bs.has(c));
  const rows = (await A.query(`SELECT ${jsUse.join(",")} FROM job_sources`)).rows.filter((r) => want.has(r.job_id));
  const upd = jsUse.filter((c) => !["job_id", "source", "url"].includes(c)).map((c) => `${c}=EXCLUDED.${c}`).join(",");
  await inParallel(chunks(rows, 100).map((chunk) => () => insertRows("job_sources", jsUse, chunk, `ON CONFLICT (job_id, source, url) DO UPDATE SET ${upd}`)));
  console.log("job_sources copied", rows.length);
}

const cnt = async (p, t) => (await p.query(`select count(*)::int n from ${t}`)).rows[0].n;
const after = await cnt(B, "jobs");
console.log("verify: jobs that belong on the target", want.size, "| target jobs", after, "| target job_sources", await cnt(B, "job_sources"));
await A.end(); await B.end();
// A copy that still does not match (allowing 1 percent for jobs the scraper changed while this ran) is a failed run: GitHub shows it red and tries again.
if (refused || Math.abs(after - want.size) > Math.max(5, want.size * 0.01)) { console.error("MISMATCH: the target does not match the source after the copy."); process.exit(1); }
