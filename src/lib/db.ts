import { Pool } from "pg";

const g = globalThis as unknown as { __pools?: { users: Pool; jobs: Pool; router: Pool } };
/** Removes parameters we handle ourselves (we set ssl in code). Parsed properly: a regex missed "?pgbouncer=true&sslmode=require",
 *  and a leftover sslmode makes pg print a security warning on every start. */
export function cleanUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of ["sslmode", "channel_binding", "pgbouncer"]) u.searchParams.delete(k);
    return u.toString();
  } catch { return url.replace(/([?&])(sslmode|channel_binding|pgbouncer)=[^&]*&?/gi, "$1").replace(/[?&]$/, ""); }
}
function make(url: string, max = Number(process.env.DB_POOL_MAX ?? 10)) {
  const hosted = process.env.DB_SSL === "1" || /sslmode=require|supabase\.(co|com)|neon\.tech|render\.com|railway\.app|tidbcloud\.com/.test(url);
  const p = new Pool({
    connectionString: cleanUrl(url),
    ssl: hosted ? { rejectUnauthorized: false } : undefined,
    max, // serverless hosts: set DB_POOL_MAX=3 and use the provider's pooled connection string
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 8_000), // remote databases need a few seconds for the first TLS connection
    idleTimeoutMillis: 30_000,
    statement_timeout: 20_000,
  });
  // An idle client dying (DB restart, network blip) must never crash the process.
  p.on("error", (e) => console.error("[db] idle client error:", e.message));
  return p;
}

/**
 * Failover per database. <PRIMARY> is the main URL; <FALLBACKS> (comma separated) are read-only standbys.
 * If the primary is unreachable, reads are answered from the first reachable standby for 30 s at a time, then the primary is retried.
 * Writes never go to a standby (they fail with a clear error and the UI shows a retry message).
 */
type FoState = { downUntil: number; using: "primary" | "fallback"; lastError: string };
const isConnError = (e: unknown) => /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|57P0|08|53300)/.test((e as { code?: string }).code ?? "") || /timeout|terminated|Connection|ENOTFOUND/i.test((e as Error).message ?? "");
const isRead = (q: unknown) => /^\s*(with|select|show|explain)\b/i.test(typeof q === "string" ? q : (q as { text?: string })?.text ?? "");
function makeFailover(url: string, fallbackUrls: string, state: FoState): Pool {
  const primary = make(url);
  const fallbacks = fallbackUrls.split(",").map((x) => x.trim()).filter(Boolean).map((u) => make(u, 3));
  if (!fallbacks.length) return primary;
  const query = async (...args: unknown[]) => {
    const run = (p: Pool) => (p.query as (...a: unknown[]) => Promise<unknown>).apply(p, args);
    if (Date.now() >= state.downUntil) {
      try { const r = await run(primary); state.using = "primary"; return r; }
      catch (e) { if (!isConnError(e)) throw e; state.downUntil = Date.now() + 30_000; state.lastError = (e as Error).message; console.error("[db] primary unreachable, switching to fallback:", state.lastError); }
    }
    if (!isRead(args[0])) throw Object.assign(new Error("The database is temporarily read-only (primary unreachable)."), { code: "DB_READ_ONLY" });
    let last: unknown;
    for (const f of fallbacks) { try { const r = await run(f); state.using = "fallback"; return r; } catch (e) { last = e; } }
    throw last;
  };
  return new Proxy(primary, { get: (t, k) => (k === "query" ? query : (() => { const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; })()) });
}

/**
 * Two logical databases:
 *   users = accounts, sessions, saved jobs, follows, prefs, notifications   (DATABASE_URL, e.g. Supabase: small, needs fast logins)
 *   jobs  = companies, jobs, job_sources, meta                              (JOBS_DATABASE_URL, e.g. TiDB: large, written by the scraper)
 * If JOBS_DATABASE_URL is not set, both are the same database and nothing changes.
 * `pool` routes each statement by the tables it names, so existing code keeps working; a statement that names tables from
 * both sides cannot run in one database and throws, which is why those cases are split into two queries in code.
 */
const REF = (names: string) => new RegExp(`\\b(?:from|join|into|update|table)\\s+(?:only\\s+)?(?:public\\.)?(?:${names})\\b`, "i"); // table references only (user_prefs has a column called "companies")
const USER_T = REF("users|sessions|user_jobs|user_prefs|user_follows|notifications|company_reviews");
const JOB_T = REF("companies|jobs|job_sources|job_expiry|meta|live_events");
const split = !!process.env.JOBS_DATABASE_URL;
const stUsers: FoState = { downUntil: 0, using: "primary", lastError: "" };
const stJobs: FoState = split ? { downUntil: 0, using: "primary", lastError: "" } : stUsers;
if (!g.__pools) {
  const users = makeFailover(process.env.DATABASE_URL ?? "", process.env.DATABASE_FALLBACK_URLS ?? "", stUsers);
  const jobs = split ? makeFailover(process.env.JOBS_DATABASE_URL!, process.env.JOBS_FALLBACK_URLS ?? "", stJobs) : users;
  const sqlOf = (q: unknown) => (typeof q === "string" ? q : (q as { text?: string })?.text ?? "");
  const pick = (q: unknown): Pool => {
    const t = sqlOf(q);
    const u = USER_T.test(t), j = JOB_T.test(t);
    if (split && u && j) throw new Error("Cross-database query (user tables + job tables); split it in code: " + t.replace(/\s+/g, " ").slice(0, 120));
    return u ? users : jobs;
  };
  const router = split ? new Proxy(jobs, {
    get: (t, k) => {
      if (k === "query") return (...a: unknown[]) => (pick(a[0]).query as (...x: unknown[]) => unknown).apply(pick(a[0]), a);
      if (k === "end") return () => Promise.all([users.end(), jobs.end()]).then(() => undefined);
      const v = Reflect.get(t, k); return typeof v === "function" ? v.bind(t) : v; // connect() etc. = jobs (scraper transactions)
    },
  }) : users;
  g.__pools = { users, jobs, router };
}
export const pool = g.__pools.router;
export const usersPool = g.__pools.users;
export const jobsPool = g.__pools.jobs;
/** Which database is answering right now (shown on /status and /api/health). */
export const dbMode = () => ({
  using: stUsers.using === "primary" && stJobs.using === "primary" ? "primary" : "fallback",
  users: stUsers.using, jobs: stJobs.using, split,
  primaryDownUntil: [stUsers, stJobs].map((x) => x.downUntil).filter((d) => d > Date.now()).map((d) => new Date(d).toISOString())[0] ?? null,
  lastError: stUsers.lastError || stJobs.lastError || null,
});

/** Retry a DB operation on transient connection failures. */
export async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) {
      err = e;
      const code = (e as { code?: string }).code ?? "";
      const transient = /^(ECONN|ETIMEDOUT|EPIPE|57P0|08|53300)/.test(code) || /timeout|terminated|Connection/i.test((e as Error).message);
      if (!transient) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw err;
}

export async function dbOk(): Promise<boolean> {
  try { await pool.query("SELECT 1"); return true; } catch { return false; }
}

export const JOBS_SCHEMA = `CREATE TABLE IF NOT EXISTS companies (
  key                  TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  slug                 TEXT NOT NULL,
  ats                  TEXT NOT NULL,
  categories           TEXT[] NOT NULL DEFAULT '{}',
  config               JSONB  NOT NULL DEFAULT '{}',
  website              TEXT,
  description          TEXT,
  description_source   TEXT,
  enabled              BOOLEAN NOT NULL DEFAULT TRUE,
  quarantined          BOOLEAN NOT NULL DEFAULT FALSE,
  consecutive_failures INT NOT NULL DEFAULT 0,
  last_error           TEXT,
  last_attempt         TIMESTAMPTZ,
  last_success         TIMESTAMPTZ,
  next_attempt         TIMESTAMPTZ NOT NULL DEFAULT now(),
  job_count            INT NOT NULL DEFAULT 0,
  enrich_attempted     TIMESTAMPTZ,
  UNIQUE (ats, slug)
);
CREATE INDEX IF NOT EXISTS companies_due ON companies (next_attempt) WHERE enabled;
CREATE INDEX IF NOT EXISTS companies_cat ON companies USING gin (categories);

CREATE TABLE IF NOT EXISTS jobs (
  id              TEXT PRIMARY KEY,          -- ats:slug:externalId
  external_id     TEXT,
  source          TEXT NOT NULL,
  company         TEXT NOT NULL,
  company_key     TEXT NOT NULL,
  title           TEXT NOT NULL,
  location        TEXT,
  remote          BOOLEAN NOT NULL DEFAULT FALSE,
  url             TEXT NOT NULL,
  description     TEXT,
  posted_at       TIMESTAMPTZ,
  deadline        TIMESTAMPTZ,               -- only set when a real deadline was found
  deadline_origin TEXT,                      -- 'api' | 'description'
  first_seen      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen       TIMESTAMPTZ NOT NULL DEFAULT now(),
  status          TEXT NOT NULL DEFAULT 'open',
  ai_summary      TEXT,
  skills          TEXT[] NOT NULL DEFAULT '{}',
  level           TEXT
);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS skills TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS level TEXT;
CREATE INDEX IF NOT EXISTS jobs_skills ON jobs USING gin (skills);
CREATE INDEX IF NOT EXISTS jobs_level ON jobs (level) WHERE status='open';
CREATE INDEX IF NOT EXISTS jobs_status_posted ON jobs (status, posted_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS jobs_first_seen ON jobs (first_seen DESC);
CREATE INDEX IF NOT EXISTS jobs_company ON jobs (company_key);
CREATE INDEX IF NOT EXISTS jobs_deadline ON jobs (deadline) WHERE deadline IS NOT NULL;
-- v4: classification, salary (only when disclosed), change tracking, duplicate linking
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS employment_type TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_mode TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_min NUMERIC;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_max NUMERIC;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_currency TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_period TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS content_hash TEXT;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS first_scraped_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS tier SMALLINT NOT NULL DEFAULT 2;      -- 1 = first category (companies.md), 2 = the rest; decides scan order only, never shown to users
ALTER TABLE companies ADD COLUMN IF NOT EXISTS not_possible TEXT;                 -- set from "[not possible: reason]" in companies.md: no public feed or blocked for bots; skipped by the scan unless an admin forces it
ALTER TABLE companies ADD COLUMN IF NOT EXISTS scan_force BOOLEAN NOT NULL DEFAULT false; -- admin "Fetch now": scan even if already covered this round
CREATE INDEX IF NOT EXISTS jobs_employment ON jobs (employment_type) WHERE status='open';
CREATE INDEX IF NOT EXISTS jobs_workmode ON jobs (work_mode) WHERE status='open';
CREATE INDEX IF NOT EXISTS jobs_dedupe ON jobs (company_key, dedupe_key) WHERE status='open';
CREATE INDEX IF NOT EXISTS jobs_updated ON jobs (updated_at DESC) WHERE updated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS jobs_salary ON jobs (salary_max) WHERE salary_max IS NOT NULL;
-- The same opening seen through another source (e.g. company ATS + an aggregator). jobs.* keeps the canonical record.
CREATE TABLE IF NOT EXISTS job_sources (
  job_id      TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,
  url         TEXT NOT NULL,
  external_id TEXT,
  first_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, source, url)
);

-- ids of jobs removed by the maximum-age rule: remembered so a job that is still listed is not re-added as "new"
CREATE TABLE IF NOT EXISTS job_expiry (id TEXT PRIMARY KEY, company_key TEXT NOT NULL, removed_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS job_expiry_company ON job_expiry (company_key);
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
`;
/** Optional: trigram search index. Skipped silently on databases without pg_trgm (e.g. TiDB). */
export const TRGM_SCHEMA = `CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS jobs_search ON jobs USING gin ((title || ' ' || company || ' ' || coalesce(location,'')) gin_trgm_ops);
`;
export const USER_SCHEMA = `CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,            -- stored lowercase
  name          TEXT,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login    TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,                   -- sha256 of the cookie token; the raw token is never stored
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
CREATE TABLE IF NOT EXISTS user_jobs (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id     TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('saved','applied')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, job_id, kind)
);
CREATE TABLE IF NOT EXISTS user_prefs (
  user_id        BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  roles          TEXT[] NOT NULL DEFAULT '{}',   -- keywords matched against job titles
  skills         TEXT[] NOT NULL DEFAULT '{}',
  companies      TEXT[] NOT NULL DEFAULT '{}',   -- company keys
  categories     TEXT[] NOT NULL DEFAULT '{}',
  levels         TEXT[] NOT NULL DEFAULT '{}',
  remote_only    BOOLEAN NOT NULL DEFAULT FALSE,
  alerts_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  watch_checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- v4: watchlist, reminders, in-app notifications
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS watch_checked_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS locations TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS employment TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS remind_days INT[] NOT NULL DEFAULT '{7,3,1}';
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS remind_inapp BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS remind_email BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS watch_inapp BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS watch_email BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE user_prefs ADD COLUMN IF NOT EXISTS digest_sent_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS user_follows (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_key TEXT NOT NULL,  -- no FK: companies may live in another database
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_key)
);
ALTER TABLE user_follows DROP CONSTRAINT IF EXISTS user_follows_company_key_fkey;  -- companies may live in another database
CREATE TABLE IF NOT EXISTS notifications (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,                 -- 'watch' | 'deadline'
  job_id     TEXT,
  title      TEXT NOT NULL,
  body       TEXT,
  url        TEXT,
  dedupe     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at    TIMESTAMPTZ,
  emailed_at TIMESTAMPTZ,
  UNIQUE (user_id, dedupe)
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS company_reviews (
  id          BIGSERIAL PRIMARY KEY,
  company_key TEXT NOT NULL,  -- no FK: companies may live in another database
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating      SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title       TEXT NOT NULL DEFAULT '',
  body        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_key, user_id)
);
CREATE INDEX IF NOT EXISTS company_reviews_company ON company_reviews (company_key, created_at DESC);

`;
export const SCHEMA = JOBS_SCHEMA + USER_SCHEMA; // single-database layout

/** Create/upgrade tables on whichever database(s) are configured. Idempotent. */
export async function initSchema() {
  await jobsPool.query(JOBS_SCHEMA);
  await jobsPool.query(TRGM_SCHEMA).catch((e) => console.warn("[db] trigram search index skipped:", (e as Error).message));
  await usersPool.query(USER_SCHEMA);
}


export async function setMeta(k: string, v: string) {
  await pool.query(`INSERT INTO meta (k,v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=$2, updated_at=now()`, [k, v]);
}
