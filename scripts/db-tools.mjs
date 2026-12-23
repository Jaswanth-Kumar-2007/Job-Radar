// Usage: node --env-file=.env scripts/db-tools.mjs <ping|size> [DB_NAME...]
import pg from "pg";
const [cmd, ...names] = process.argv.slice(2);
const list = names.length ? names : Object.keys(process.env).filter((k) => k.startsWith("DB_") && /URL|NEON|SUPA|LOCAL/.test(k) && !k.startsWith("DB_SSL") && !k.startsWith("DB_POOL"));
for (const n of list) {
  const raw = process.env[n]; if (!raw) { console.log(n, "not set"); continue; }
  const hosted = !/localhost/.test(raw);
  const c = new pg.Client({ connectionString: raw.replace(/[?&]sslmode=[^&]*/, ""), ssl: hosted ? { rejectUnauthorized: false } : undefined, connectionTimeoutMillis: 15000 });
  try {
    await c.connect();
    const v = await c.query("select version() v, pg_database_size(current_database())/1048576 mb");
    const t = await c.query("select count(*)::int n from information_schema.tables where table_schema='public'");
    console.log(n, "OK", v.rows[0].v.split(" ").slice(0, 2).join(" "), `${Math.round(v.rows[0].mb)} MB`, `${t.rows[0].n} tables`);
    if (cmd === "size") { const r = await c.query("select relname, pg_total_relation_size(oid)/1048576 mb from pg_class where relkind in ('r','i') and relnamespace='public'::regnamespace order by 2 desc limit 8"); r.rows.forEach((x) => console.log("   ", x.relname, Math.round(x.mb), "MB")); }
  } catch (e) { console.log(n, "FAIL", e.message); } finally { await c.end().catch(() => {}); }
}
