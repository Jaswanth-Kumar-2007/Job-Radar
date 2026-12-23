#!/bin/sh
# Re-copy local data to Supabase project 1 with the v4 schema (background job)
cd "$(dirname "$0")/.."
export DATABASE_URL="$(node --env-file=.env -p 'process.env.DB_SUPA1')"
npm run db:init
node --env-file=.env -e '
import("pg").then(async({default:pg})=>{const c=new pg.Client({connectionString:process.env.DB_SUPA1.replace(/[?&]pgbouncer=[^&]*/,""),ssl:{rejectUnauthorized:false}});await c.connect();await c.query("TRUNCATE jobs CASCADE");await c.end();console.log("truncated jobs")})'
node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_SUPA1 2500
echo SYNC-DONE
