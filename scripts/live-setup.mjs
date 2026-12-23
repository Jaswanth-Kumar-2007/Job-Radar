// Creates the live_events table in the Neon database. Usage: node --env-file=.env scripts/live-setup.mjs
import pg from "pg";
const u = (process.env.DATABASE_URL_UNPOOLED ?? process.env.NEON_DATABASE_URL).replace(/[?&](sslmode|channel_binding)=[^&]*/g, "");
const c = new pg.Client({ connectionString: u, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000 });
await c.connect();
await c.query(`CREATE TABLE IF NOT EXISTS live_events (
  id bigserial PRIMARY KEY, company text NOT NULL, title text NOT NULL, url text, created_at timestamptz NOT NULL DEFAULT now())`);
console.log("live_events ready");
await c.end();
