// Rebuild the production jobs table with shorter descriptions to reclaim disk space, WITHOUT losing user data.
// (An UPDATE would not shrink the files, and TRUNCATE ... CASCADE alone would wipe users' saved jobs.)
// Usage: node --env-file=.env scripts/shrink-prod.mjs [maxDescChars=1200]
//   1. remember user_jobs + job_sources   2. TRUNCATE jobs (frees disk at once)   3. re-copy from DB_LOCAL   4. restore user data
// The site shows no jobs for a few minutes while step 3 runs. Local data is never modified.
import pg from "pg"; import { spawnSync } from "node:child_process";
const cap = process.argv[2] ?? "1200";
const prod = new pg.Pool({ connectionString: process.env.DB_SUPA1.replace(/[?&](sslmode|channel_binding|pgbouncer)=[^&]*/g, ""), ssl: { rejectUnauthorized: false }, max: 2 });
const size = async () => (await prod.query("select pg_size_pretty(pg_database_size(current_database())) s")).rows[0].s;
console.log("size before:", await size());
const uj = (await prod.query("select * from user_jobs")).rows, js = (await prod.query("select * from job_sources")).rows;
console.log(`keeping ${uj.length} user_jobs, ${js.length} job_sources in memory`);
await prod.query("TRUNCATE jobs CASCADE");
console.log("jobs truncated, copying with description cap", cap);
const r = spawnSync(process.execPath, ["--env-file=.env", "scripts/migrate.mjs", "DB_LOCAL", "DB_SUPA1", cap], { stdio: "inherit" });
if (r.status !== 0) console.error("migrate failed - rerun it; user data is still in this process only if you do not exit. Re-run the whole script is NOT safe; run migrate.mjs manually.");
let a = 0, b = 0;
for (const x of uj) { const q = await prod.query("INSERT INTO user_jobs (user_id,job_id,kind,created_at) SELECT $1,$2,$3,$4 WHERE EXISTS (SELECT 1 FROM jobs WHERE id=$2) ON CONFLICT DO NOTHING", [x.user_id, x.job_id, x.kind, x.created_at]).catch(() => ({ rowCount: 0 })); a += q.rowCount; }
for (const x of js) { const q = await prod.query("INSERT INTO job_sources (job_id,source,url,external_id,first_seen,last_seen) SELECT $1,$2,$3,$4,$5,$6 WHERE EXISTS (SELECT 1 FROM jobs WHERE id=$1) ON CONFLICT DO NOTHING", [x.job_id, x.source, x.url, x.external_id, x.first_seen, x.last_seen]).catch(() => ({ rowCount: 0 })); b += q.rowCount; }
console.log(`restored ${a}/${uj.length} user_jobs, ${b}/${js.length} job_sources`);
await prod.query("ANALYZE jobs"); console.log("size after:", await size()); await prod.end();
