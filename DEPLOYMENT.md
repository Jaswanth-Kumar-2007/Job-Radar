# Job Radar: storage architecture and deployment

## 0. Production layout (current)

| Piece | Service | Why |
|---|---|---|
| Website + API | Vercel, region `fra1` (see `vercel.json`) | same city as the databases |
| Accounts, sessions, saved jobs, follows, preferences, notifications | **Supabase, Frankfurt** (`DATABASE_URL`) | small, needs fast logins |
| Jobs, companies, scraper state | **Neon, Frankfurt** (`JOBS_DATABASE_URL`) | real Postgres; the feed query is 0.4 s here vs 3 s on TiDB |
| Jobs standby | **TiDB Cloud, Postgres mode** (`JOBS_FALLBACK_URLS`) | large free storage; only read if Neon is down |
| Accounts standby | second Supabase project (`DATABASE_FALLBACK_URLS`) | empty copy: keeps pages answering if the main one is down |
| Shared cache | Upstash Redis, Frankfurt (`UPSTASH_REDIS_REST_URL/TOKEN`) | public lists, sessions, `/api/me` |
| Scraper | GitHub Actions, about once a week (`.github/workflows/ingest.yml`, started by `schedule.yml`) | free; Chromium for the browser-based sources |
| Standby sync | GitHub Actions, after each scrape (`sync-standby.yml`, started by `schedule.yml`) | mirrors recent changes Neon -> TiDB |

Failover is automatic and per database: after a connection failure the site answers reads from the standby for 30 s, then tries the primary again. `/api/health` shows `dbMode`.

### Secrets and variables
- **Vercel** (import `.env.vercel`): `DATABASE_URL`, `DATABASE_FALLBACK_URLS`, `JOBS_DATABASE_URL`, `JOBS_FALLBACK_URLS`, `DB_POOL_MAX=3`, `SITE_URL`, `ADMIN_EMAILS`, `GEMINI_API_KEY`, `AI_MODEL`, `DESC_MAX=1200`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
- **GitHub repository secrets**: `DATABASE_URL`, `JOBS_DATABASE_URL`, `TIDB_FALLBACK_URL` (optional: `MUSE_API_KEY`, `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `JOOBLE_API_KEY`).
- **Admin "Fetch data now" starts the scraper instantly** when Vercel has `GITHUB_REPO` (`owner/name`) and `GITHUB_DISPATCH_TOKEN`. Create the token under GitHub > Settings > Developer settings > Fine-grained tokens: repository access = this repo only, permission **Actions: Read and write**. Without them the button still marks sources as due and the next 12-hour check ("Check schedule") starts the fetch.
- **Self-healing scraper:** see the "How updates are kept running" section of the README (the "Check schedule" workflow every 12 hours starts a weekly fetch, and a retry 12 hours after a failure; the keep-alive link, called by a daily Vercel Cron and by cron-job.org every hour, is the backup when GitHub skips a check; it needs `GITHUB_REPO` and `GITHUB_DISPATCH_TOKEN` on Vercel).
- **Retention:** `JOB_MAX_AGE_DAYS` (default 30; set it on Vercel and in `ingest.yml`; `0` disables the age cap) and `JOB_TOMBSTONE_DAYS` (default 180). See the "Job lifecycle" section of the README. The admin panel shows the rules, counts and a removal forecast.
- Never commit `.env*` (all ignored except `.env.example`).

### First-time setup
1. Create the tables: `npm run db:init` with `DATABASE_URL` and `JOBS_DATABASE_URL` set (creates user tables on one, job tables on the other).
2. Fill the jobs database: Actions > Fetch jobs > Run workflow (first runs cover thousands of sources over a few hours), or copy from a local database: `node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_NEON_FRA 1200`.
3. Fill the standby: Actions > Sync standby database > Run workflow with "Full copy" ticked. After that it is copied automatically after every scrape.
3a. Check the schedule: Actions > Check schedule > Run workflow, then open the run and read its summary ("Fetch jobs: ..." and "Standby copy: ..."). It then runs by itself every 12 hours. It uses the secret `JOBS_DATABASE_URL` (or `DATABASE_URL`) to ask how many companies are due.
4. Make yourself admin: add your email to `ADMIN_EMAILS` or `npm run make-admin -- you@example.com`.

### Limits to watch
**Storage guard (`src/lib/storage.ts`):** `JOBS_DB_LIMIT_MB` (default 512) is the Neon limit (1 GB plan). At 90 % the cleanup gets stricter (closed jobs kept 3 days, max age 21 days, removed ids remembered 45 days), at 95 % stricter again (14 days), and a fetch run stops adding companies when the real data is over 98 %. The admin panel shows the size and percentage. Per-run company lists are kept 4 weeks, old notifications 90 days.

Free tiers: check storage monthly (Supabase accounts DB is tiny; the Neon jobs DB is about 0.3 GB and grows with the scraper). `DESC_MAX` caps stored description text; closed jobs are purged after 30 days.

---


## 1. What actually uses storage (measured on the local database)

| Consumer | Size | Notes |
| --- | --- | --- |
| `jobs.description` | ~509 MB of 675 MB (before the cap) | Full text of ~160k postings, averaging 4.3 KB |
| Indexes (trigram search, pkey, skills, ...) | ~110 MB | The title/company/location trigram index is the largest |
| Everything else (companies, users, sessions, notifications) | < 5 MB | Negligible |

Decisions taken, based on those numbers:

1. **Descriptions are capped at 2,500 characters** (`DESC_MAX`). Every job keeps its `url`, so the full text is one click away at the source. This took the dataset from 675 MB to about 334 MB with all 160k jobs.
2. **Closed jobs are deleted after 30 days** unless a user saved or applied to them (done in `maintenance()` every cycle).
3. **Only open jobs plus recently closed ones are copied** when migrating.

## 2. Do we need more than PostgreSQL? (evaluated, not blindly adopted)

| Option | Verdict for this project's scale |
| --- | --- |
| Postgres for jobs, companies, users, alerts | **Keep.** Everything is relational, and queries are 20-200 ms at 160k rows. |
| Object storage (Cloudflare R2 free: 10 GB, no egress fees) for raw payloads / HTML snapshots | **Not needed yet.** We do not store raw payloads or snapshots, so there is nothing to offload. Adopt R2 only if you decide to archive raw source responses or full descriptions; the DB would then keep a 2.5 KB excerpt plus an object key. |
| Cache (Redis/Upstash) | **Not needed.** `/api/v1/*` already has a short in-process cache with a stale-on-error fallback, and the CDN can cache public GETs. Revisit when running several web instances. |
| Dedicated search (Meilisearch/Typesense/OpenSearch) | **Not needed.** The trigram index answers keyword search fast. Revisit above ~1M jobs or when ranked fuzzy search is required. |
| Separate ingestion logs / monitoring | **Already covered:** per-source `last_success`, `last_error`, `consecutive_failures`, `job_count` live on `companies` and are shown on `/status`. A hosted log service is optional. |

**Recommended production architecture (smallest thing that works):**

- **Database:** one Postgres. Supabase Free (500 MB) fits today's capped dataset (about 334 MB) but has little headroom as aggregators add jobs; **Supabase Pro (8 GB) or Neon Launch** is the comfortable choice. Neon Free is 0.5 GB per project in the current plans; check your console. Use a second free project only as a *backup target*, not as a second live database (splitting live tables across providers adds failure modes and cross-DB joins you do not have today).
- **Web:** Vercel (or any Node host / the Docker image). It is stateless.
- **Worker:** one always-on process with at least 1 GB RAM (Chromium is used for Google/Meta/Apple/Microsoft). Railway, Render, Fly.io, or your own machine pointed at the hosted database.

## 3. Migrating the database safely

The local database stays untouched throughout: it is both source and rollback.

```bash
# 1. Create the schema on the target (also adds the companies list; about 5 minutes over the internet)
DATABASE_URL="<target url>" npm run db:init

# 2. Copy data (descriptions capped, closed jobs older than 30 days skipped). Resumable: re-running is safe.
node --env-file=.env scripts/migrate.mjs DB_LOCAL DB_SUPA1 2500

# 3. Integrity check: the script prints source vs target job counts; also compare:
#    select count(*) from jobs where status='open';   -- on both
# 4. Point DATABASE_URL at the target (web + worker) and restart both.
```

If anything looks wrong, point `DATABASE_URL` back at the local database: nothing was changed there.

**Backups:** `pg_dump "$DATABASE_URL" -Fc -f jobradar.dump` (jobs are re-creatable by the worker, but users, saved jobs, follows and preferences are not). Supabase Pro and Neon include point-in-time restore; on a free tier, schedule the `pg_dump` weekly (a GitHub Actions cron works). Or `node scripts/migrate.mjs DB_SUPA1 DB_SUPA2` copies the data to the spare project.

## 4. Deploying

### Web on Vercel
1. Push the repo to GitHub, import it in Vercel (Framework: Next.js).
2. Environment variables: `DATABASE_URL` (pooled string, port 6543 on Supabase), `DB_POOL_MAX=3`, `SITE_URL=https://<your-domain>`, optional `GEMINI_API_KEY`.
3. Deploy. Check `https://<domain>/api/health` and `/status`.

### Web with Docker (any host)
`docker build -f Dockerfile.web -t jobradar-web .` then run with the same variables; it listens on port 3000 and has a health check.

### Worker (always-on)
`docker build -f Dockerfile.worker -t jobradar-worker .` and run with `DATABASE_URL`, `REFRESH_MINUTES=60`, `RETRY_MINUTES=5`, plus any aggregator keys. It needs outbound internet only. Without Docker: `npm ci && npx playwright install --with-deps chromium && npm run worker`.

### After the first deploy
- Open `/status`: every source shows last success, failures and job count.
- Create an account, follow a company, save a job that has a closing date, and open the bell menu.
- Rotate any credential that was ever pasted into a chat or committed.

## 5. Sign-in and email

Accounts, sessions (httpOnly cookie, hashed token) and password hashing (scrypt) are built in. **Not implemented:** email verification, password reset and email delivery. Until email verification exists, the email notification path is disabled on purpose (it would otherwise email unverified addresses). Reminders and watchlist alerts are delivered in-app (bell icon and the Alerts page).
