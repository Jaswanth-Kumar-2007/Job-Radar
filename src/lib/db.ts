import { Pool } from "pg";

const g = globalThis as unknown as { __pool?: Pool };
function make(url: string, max = Number(process.env.DB_POOL_MAX ?? 10)) {
  const hosted = process.env.DB_SSL === "1" || /sslmode=require|supabase\.(co|com)|neon\.tech|render\.com|railway\.app/.test(url);
  const p = new Pool({
    connectionString: url.replace(/([?&])(sslmode|channel_binding|pgbouncer)=[^&]*&?/g, "$1").replace(/[?&]$/, ""),
    ssl: hosted ? { rejectUnauthorized: false } : undefined,
    max, // serverless hosts: set DB_POOL_MAX=3 and use the provider's pooled connection string
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 20_000,
  });
  // An idle client dying (DB restart, network blip) must never crash the process.
  p.on("error", (e) => console.error("[db] idle client error:", e.message));
  return p;
}

/**
 * Failover: DATABASE_URL is the primary. DATABASE_FALLBACK_URLS (comma separated) are read-only standbys, e.g. a copy kept
 * with scripts/migrate.mjs. If the primary is unreachable, reads are answered from the first reachable standby for 30 s at a time,
 * then the primary is tried again. Writes never go to a standby (they fail with a clear error and the UI shows a retry message).
 */
const state = { downUntil: 0, using: "primary" as "primary" | "fallback", lastError: "" };
const isConnError = (e: unknown) => /^(ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|57P0|08|53300)/.test((e as { code?: string }).code ?? "") || /timeout|terminated|Connection|ENOTFOUND/i.test((e as Error).message ?? "");
const isRead = (q: unknown) => /^\s*(with|select|show|explain)\b/i.test(typeof q === "string" ? q : (q as { text?: string })?.text ?? "");
function makeFailover(): Pool {
  const primary = make(process.env.DATABASE_URL ?? "");
  const fallbacks = (process.env.DATABASE_FALLBACK_URLS ?? "").split(",").map((x) => x.trim()).filter(Boolean).map((u) => make(u, 3));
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
export const pool = g.__pool ?? (g.__pool = makeFailover());
/** Which database is answering right now (shown on /status and /api/health). */
export const dbMode = () => ({ using: state.using, primaryDownUntil: state.downUntil > Date.now() ? new Date(state.downUntil).toISOString() : null, lastError: state.lastError || null });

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

export const SCHEMA = `
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS companies (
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
CREATE INDEX IF NOT EXISTS jobs_search ON jobs USING gin ((title || ' ' || company || ' ' || coalesce(location,'')) gin_trgm_ops);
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

CREATE TABLE IF NOT EXISTS users (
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
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS user_follows (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_key TEXT NOT NULL REFERENCES companies(key) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_key)
);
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

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
`;

export async function setMeta(k: string, v: string) {
  await pool.query(`INSERT INTO meta (k,v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=$2, updated_at=now()`, [k, v]);
}
