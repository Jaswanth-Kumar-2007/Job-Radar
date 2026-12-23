<p align="center"><img src="docs/banner.svg" alt="Job Radar" width="100%"></p>

<p align="center">
  <a href="https://job-radar-lilac.vercel.app"><img src="https://img.shields.io/badge/Live-job--radar--lilac.vercel.app-3B2D7A?style=for-the-badge" alt="Live site"></a>
  <img src="https://img.shields.io/badge/API-open%20%C2%B7%20no%20key-1F8A5B?style=for-the-badge" alt="Open API">
</p>
<p align="center">
  <img src="https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white" alt="Next.js">
  <img src="https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/Neon-00E599?logo=neon&logoColor=black" alt="Neon">
  <img src="https://img.shields.io/badge/Supabase-3ECF8E?logo=supabase&logoColor=white" alt="Supabase">
  <img src="https://img.shields.io/badge/TiDB-DC150B?logo=pingcap&logoColor=white" alt="TiDB">
  <img src="https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white" alt="Redis">
  <img src="https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white" alt="Playwright">
  <img src="https://img.shields.io/badge/GitHub%20Actions-2088FF?logo=githubactions&logoColor=white" alt="GitHub Actions">
  <img src="https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white" alt="Vercel">
  <img src="https://img.shields.io/badge/Gemini-8E75B2?logo=googlegemini&logoColor=white" alt="Gemini">
</p>

# Job Radar

**Every job. One radar.** Job Radar watches the career pages of about 2,000 companies (big tech, HFT and quant firms, hardware, Indian IT, startups) and refreshes them automatically every 4 hours. It shows real closing deadlines and salaries only when the employer published them, links duplicates across sources, and exposes everything through an open API.

![Landing page](docs/screenshots/01-landing.png)

## Contents
[Screenshots](#screenshots) · [Features](#features) · [Tech stack](#tech-stack) · [Project layout](#project-layout) · [Architecture](#architecture) · [Database layout and failover](#database-layout-and-failover) · [Job lifecycle and cleanup](#job-lifecycle-and-cleanup) · [Admin panel](#admin-panel) · [Keeping updates running](#how-updates-are-kept-running) · [Free-tier budget](#free-tier-budget) · [Run locally](#run-locally) · [Deploy](#deploy) · [Configuration](#configuration) · [Sources](#sources) · [API](#api-open-cors--no-key) · [Reliability](#how-it-stays-reliable)

## Screenshots
| | |
|---|---|
| ![Dashboard](docs/screenshots/04-dashboard.png) **Dashboard**: recommendations, fresh jobs, closing soon | ![Jobs](docs/screenshots/05-jobs.png) **Jobs**: multi-select filters and discovery tabs |
| ![Job detail](docs/screenshots/06-job-detail.png) **Job detail**: structured description, skills, sources, apply link | ![Watchlist](docs/screenshots/07-watchlist.png) **Watchlist**: follow companies, get notified |
| ![Salaries](docs/screenshots/08-salaries.png) **Salary insights**: only salaries stated in postings | ![Companies](docs/screenshots/09-companies.png) **Companies**: profiles with open roles |
| ![Login](docs/screenshots/03-login.png) **Log in / sign up**: one layout for both | ![Features](docs/screenshots/02-features.png) **Landing features**: interactive selector |

![Admin panel](docs/screenshots/10-admin.png)
*Admin panel: scraper health, "Fetch data now", and the data-retention rules with a removal forecast.*

![Loading animation](docs/screenshots/11-loading.png)
*While data loads, a runner sprints to a company building.*

## Features
- **Fresh, official data:** career-page APIs (Greenhouse, Lever, Ashby, SmartRecruiters, Workday, Eightfold, Amazon, ...), headless-browser scraping for sites with no API (Google, Meta, Apple, Microsoft, NVIDIA, ...), plus aggregator APIs. Refreshed every 4 hours (six runs a day, sized for free-tier limits); failures retry at the next run.
- **Filters** (multi-select, combinable): company, category, domain (AI/ML, hardware, quant, data, DevOps, security), region (India or international), work style, job type, level, skills, disclosed salary, posted or closing date, source.
- **Discovery tabs:** new on Radar, posted 24h / 7d, recently updated, internships, closing soon. Both the posting date and the date Job Radar discovered a job are tracked. The default feed rotates between companies so one big batch cannot fill the page.
- **Real deadlines and salaries only:** shown when the source publishes them. Nothing is estimated.
- **Duplicate detection:** the same opening on several sources becomes one job with extra sources linked.
- **Accounts:** saved and applied jobs, preferences, company watchlist, in-app notifications, deadline reminders (7, 3 and 1 day before a real deadline).
- **Recommendations** with a relevance score and the reasons for it, and **salary insights** by company, role and city.
- **Skills and level** extracted for every job (about 230 skills; internship, entry, mid, senior, lead).
- **Open API**, RSS for any search, and optional **AI** summary, resume fit, cover letter and Q&A (Google Gemini).
- **Admin panel:** tabs for Overview (scraper health, "Fetch data now", retention rules and forecast), Users (search, make or remove admin, sign out, delete), Companies (state, fetch now, enable or disable) and Jobs (search, close, reopen, delete).
- **Fast and resilient:** Redis cache, Frankfurt-region hosting, automatic database failover, a loading animation instead of spinners.

## Tech stack
| Layer | Technology |
|---|---|
| **Website and API** | Next.js 15 (App Router, standalone build), React 19, TypeScript, hosted on Vercel (region `fra1`) |
| **Scraper** | Node.js with `tsx`, per-site adapters, Playwright (headless Chromium) for sites without an API, run every 4 hours by GitHub Actions |
| **Databases** | PostgreSQL through `pg`: Supabase (accounts), Neon (jobs), TiDB Cloud in Postgres mode (jobs standby), a second Supabase project (accounts standby) |
| **Cache** | Upstash Redis over REST, with an in-memory first layer |
| **Auth** | Own email and password accounts: scrypt hashes, random session tokens (only their SHA-256 is stored), HttpOnly cookies |
| **AI (optional)** | Google Gemini over REST: job summary, resume fit, cover letter, Q&A |
| **Realtime (optional)** | Neon Realtime for the live jobs stream |
| **CI and hosting** | GitHub Actions (scraper, standby sync), Vercel (web), Docker files for self-hosting |

## Project layout
```
src/app/           Next.js pages and API routes (/api/v1 is the open API, /api/admin is admin only)
src/components/    UI: job cards, filters, dashboard, admin panel, loading animation
src/lib/           database router and failover, auth, Redis, retention rules, queries, recommendations
src/scraper/       adapters per career-site type, HTTP rate limiter, browser scraping, ingest and notifications
scripts/           cron-run (one scheduled pass), migrate (database copy), make-admin, discover, db tools
data/              curated companies, categories, descriptions, discovered boards
docs/              banner and screenshots
.github/workflows/ ingest.yml (scrape every 4 hours), sync-standby.yml (daily copy to the standby)
```

## Architecture
```mermaid
flowchart LR
  subgraph Sources["Company career sites and aggregators"]
    ATS["Greenhouse / Lever / Ashby / Workday ..."]
    BR["Browser-scraped sites<br/>(Google, Meta, NVIDIA ...)"]
    AGG["Aggregator APIs<br/>(Remotive, Arbeitnow ...)"]
  end

  GH["GitHub Actions<br/>scraper, every 4 hours"]
  ATS --> GH
  BR --> GH
  AGG --> GH

  subgraph Data["Databases"]
    JOBS[("Jobs database<br/>Neon, Frankfurt")]
    USERS[("Accounts database<br/>Supabase, Frankfurt")]
    JSB[("Jobs standby<br/>TiDB")]
    USB[("Accounts standby<br/>Supabase, Ireland")]
  end

  GH -->|"jobs, companies"| JOBS
  GH -->|"notifications"| USERS
  JOBS -.->|"daily mirror"| JSB

  REDIS[("Redis cache<br/>Upstash, Frankfurt")]
  WEB["Next.js app on Vercel<br/>region fra1"]
  JOBS --> WEB
  USERS --> WEB
  WEB <--> REDIS
  JSB -.->|"only if jobs DB is down"| WEB
  USB -.->|"only if accounts DB is down"| WEB

  USER(("Visitor")) --> WEB
  ADMIN(("Admin")) -->|"Fetch data now"| WEB
  WEB -->|"workflow dispatch"| GH
```

## Database layout and failover
| Data | Database | Why |
|---|---|---|
| Accounts, sessions, saved jobs, follows, preferences, notifications | **Supabase** (`DATABASE_URL`) | small, needs fast logins |
| Jobs, companies, job sources, scraper state | **Neon, Frankfurt** (`JOBS_DATABASE_URL`) | real Postgres, same region as the site |
| Jobs standby | **TiDB Cloud, Postgres mode** (`JOBS_FALLBACK_URLS`) | large free storage, read only |
| Accounts standby | second **Supabase** project (`DATABASE_FALLBACK_URLS`) | keeps pages answering |

Leave `JOBS_DATABASE_URL` empty and everything runs in the single `DATABASE_URL` database, which is how local development works. Queries are routed by table name; the few queries that mixed user and job tables were rewritten as two steps.

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Web app
  participant R as Redis
  participant P as Primary database
  participant S as Standby database
  B->>W: open /jobs
  W->>R: cached answer?
  alt cache hit
    R-->>W: jobs
  else cache miss
    W->>P: query
    alt primary reachable
      P-->>W: rows
      W->>R: store (also kept 24 h as outage fallback)
    else connection fails
      Note over W: mark primary down for 30 s
      W->>S: same read-only query
      S-->>W: rows (slightly older data)
    end
  end
  W-->>B: page
  Note over W,P: Writes never go to a standby. During an outage saving shows a clear read-only message.
```

`/api/health` reports which database is answering (`dbMode`). The primary is retried every 30 seconds.

## Job lifecycle and cleanup
The database cleans itself so it stays small. All rules live in [`src/lib/retention.ts`](src/lib/retention.ts) and run at the end of every scraper run.

```mermaid
stateDiagram-v2
  [*] --> Open: discovered by a scrape
  Open --> Closed: deadline passed
  Open --> Closed: employer removed it, or not seen for 7 days
  Closed --> Deleted: 3 days after the deadline
  Closed --> Deleted: 30 days after last seen
  Open --> Deleted: 30 days after first discovered (max age)
  Deleted --> [*]
  Open --> Open: saved or applied jobs are never deleted
```

| Rule | What happens |
|---|---|
| **Deadline passed** | Hidden immediately, deleted 3 days later. Jobs with an already-passed deadline are never stored again. |
| **Employer removed the job** | Closed when it disappears from a complete scrape or is unseen for 7 days; deleted 30 days after it was last seen. |
| **Maximum age** (`JOB_MAX_AGE_DAYS`, default 30, `0` turns it off) | A job is removed 30 days after we first discovered it, even if still listed. Its id is remembered for `JOB_TOMBSTONE_DAYS` (180) so it does not come back as a "new" job. |
| **Saved or applied jobs** | Never deleted by any rule. |

Because the very first scrape finds every job at once, all of those jobs reach the age limit on the same day, so expect a large drop then. The admin panel shows this forecast ahead of time.

## Admin panel
`/admin` is visible to users listed in `ADMIN_EMAILS` or promoted with `npm run make-admin -- you@example.com password`. It has four tabs:

| Tab | What you can do |
|---|---|
| **Overview** | Worker status, healthy and failing sources, which database is serving. **Fetch data now** marks every source as due and starts the scraper workflow on GitHub immediately (needs `GITHUB_REPO` and `GITHUB_DISPATCH_TOKEN`; otherwise the hourly run picks it up). Also "retry failing only", per-source fetch, and the problems list with the last error. |
| **Overview, Data retention** | The rules above, open and closed counts, jobs with real deadlines, jobs closing this week, database size, a 30-day removal forecast, the last cleanup result and a **Run cleanup now** button. |
| **Users** | Search accounts, see joined date, last login, saved, applied and followed counts. Make or remove admin, sign a user out everywhere, delete an account. |
| **Companies** | Every tracked company with source, job count, state (healthy, retrying, quarantined, disabled) and last error. Filter by source or state, fetch one now, enable or disable. |
| **Jobs** | Search any job by title or company, close, reopen or delete it. A deleted job is remembered so the scraper does not add it back. |

## How updates are kept running
Three layers, from first choice to last resort. Each one only acts if the one before it did not.

```mermaid
flowchart TD
  A["1. GitHub Actions schedule<br/>Fetch jobs, every 4 hours (00, 04, 08, 12, 16, 20 UTC)"] -->|"run finished"| OK(["Fresh jobs"])
  A -.->|"late, skipped or switched off<br/>(GitHub disables schedules after 60 idle days)"| K
  V["2. Vercel Cron<br/>once a day, 03:17 UTC"] --> K
  C["3. cron-job.org<br/>every hour"] --> K
  K{"/api/cron/keepalive<br/>no successful run for 5 hours?"}
  K -->|"no"| N(["Nothing to do"])
  K -->|"a run is queued or running"| N
  K -->|"yes"| D["Re-enable the workflow<br/>and start it through the GitHub API"]
  D --> A
```

| Layer | Who | When | What it does |
|---|---|---|---|
| 1 (first choice) | **GitHub Actions** `ingest.yml` | every 4 hours | scrapes, cleans up, sends notifications |
| 2 | **Vercel Cron** (`vercel.json`) | once a day (free plan limit) | calls `/api/cron/keepalive` |
| 3 | **cron-job.org** (free, external) | every hour | calls `/api/cron/keepalive` |

`/api/cron/keepalive` is safe to call as often as you like. It does nothing if a run succeeded within the last 5 hours (`KEEPALIVE_STALE_MINUTES`, read from GitHub's own run history, so the ping never wakes the jobs database), if a run is already queued or in progress, or if it started one in the last 20 minutes. Otherwise it re-enables the workflow and starts it. It answers with JSON such as `{"action":"fresh","ageMinutes":35}`; the other actions are `dispatched`, `running`, `recent-dispatch`, `no-token` and `failed`.

**Set up (once)**
1. Vercel, Settings, Environment Variables: `GITHUB_REPO` = `owner/name`, and `GITHUB_DISPATCH_TOKEN` = a fine-grained GitHub token for this repo only with **Actions: Read and write**. Redeploy.
2. Optional: set `CRON_SECRET` on Vercel (any long random string). The endpoint then rejects calls without `Authorization: Bearer <secret>`.
3. Vercel Cron needs no setup: it is declared in `vercel.json` and appears under Settings, Cron Jobs after a production deploy.
4. cron-job.org: create an account, then **Create cronjob**.
   - URL: `https://<your-site>/api/cron/keepalive`
   - Schedule: every 1 hour
   - Request method: GET
   - If you set `CRON_SECRET`: Advanced, Headers, add `Authorization` = `Bearer <secret>`
   - Enable "Save responses" while testing, and run it once with **Test run**; you should see `"action":"fresh"` or `"dispatched"`.

The admin page shows the last full scraper run and the last automatic restart. **Fetch data now** there starts a run immediately.

## Free-tier budget
The monthly allowances of free plans decide the schedule. The scraper runs **every 4 hours** (six runs a day), not hourly.

| Service | Free allowance (check the plan page, it changes) | How the project stays inside it |
|---|---|---|
| **Neon** (jobs database) | 100 compute hours a month, 1 GB storage; the compute sleeps after 5 idle minutes | Hourly runs keep it awake about 70 percent of the month. Six runs of about 30 minutes keep it awake about 15 percent. The keep-alive ping reads GitHub, not Neon, and the daily standby copy runs during a scrape when Neon is awake anyway. |
| **Supabase** (accounts) | 500 MB; projects pause after about a week without activity | The keep-alive ping runs `SELECT 1` on both accounts databases, so neither pauses. |
| **Upstash Redis** | 500,000 commands a month | Everything works without it; when it is full the site just queries the database more. |
| **GitHub Actions** | unlimited minutes for public repositories | Three parallel jobs per run. Keep the repository public. |
| **Vercel Hobby** | cron once a day, non-commercial use | The keep-alive is also called by cron-job.org. |
| **TiDB** (jobs standby) | monthly request units | one incremental copy a day |

To see how much of the Neon allowance a month used, open Neon, Billing, Usage. If you are well under after a week, you can add runs (for example every 3 hours: `7 */3 * * *` in `ingest.yml`, and `KEEPALIVE_STALE_MINUTES=240`).

## Run locally
```bash
docker compose up -d db          # Postgres
npm install && npx playwright install chromium
npm run db:init                  # create tables
npm run worker                   # background scraper: refreshes every hour, retries failures after 5 minutes
npm run dev                      # website and API on http://localhost:3000
```
`npm run ingest` does one full pass and exits. `npm run try -- google` debugs one company. `npm run make-admin -- you@example.com password` creates an admin. Optional AI: set `GEMINI_API_KEY` in `.env`.

## Deploy
Production runs on Vercel (website), GitHub Actions (scraper), Supabase, Neon and TiDB (databases) and Upstash (cache). The full guide, including secrets and first-time setup, is in **[DEPLOYMENT.md](DEPLOYMENT.md)**.

| Workflow | Schedule | Purpose |
|---|---|---|
| `ingest.yml` | every 4 hours, or the admin's "Fetch data now" | scrape sources, close and delete old jobs, create notifications; runs as 3 parallel jobs (below) |

**Parallel scraping.** One run is split over three GitHub jobs, each on its own machine and IP address: **main** (every source except Workday, plus company sync, cleanup, notifications and the "last run" stamp), **workday-0** and **workday-1** (half of the Workday companies each). Workday limits requests per IP, so spreading them over two IPs and pacing them through one shared gate (`WORKDAY_GAP_MS`) cuts the HTTP 429 errors and finishes sooner. Jobs claim companies through database leases, so none is fetched twice. The work split is set with `ONLY_ATS`, `SKIP_ATS` and `SHARD` (for example `0/2`) in `scripts/cron-run.ts`'s environment; with none of them set, one process does everything, as before.
| `sync-standby.yml` | daily | mirror recent jobs from Neon into TiDB |

**Self-healing:** see [How updates are kept running](#how-updates-are-kept-running).

Docker alternative: `docker compose --profile full up -d --build` runs the database, web app and an always-on worker. `Dockerfile.web` and `Dockerfile.worker` work on any host with Postgres.

## Configuration
Copy `.env.example`. The important settings:

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | accounts database (or everything, if `JOBS_DATABASE_URL` is empty) |
| `JOBS_DATABASE_URL` | jobs database |
| `JOBS_FALLBACK_URLS`, `DATABASE_FALLBACK_URLS` | read-only standbys, comma separated, tried in order |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | optional shared cache |
| `JOB_MAX_AGE_DAYS`, `JOB_TOMBSTONE_DAYS`, `DESC_MAX` | retention and stored description length |
| `ADMIN_EMAILS`, `GITHUB_REPO`, `GITHUB_DISPATCH_TOKEN` | admin access and instant scraper start |
| `GEMINI_API_KEY`, `AI_MODEL` | optional AI features |
| `SITE_URL` | public URL |

## How it stays reliable
| Situation | Behaviour |
|---|---|
| Healthy company | refreshed at every scheduled run (`REFRESH_MINUTES`; 60 for the local worker, 200 on GitHub) |
| Fetch fails | retried after 5 minutes (3 times), then exponential backoff up to 24 hours |
| 10 failures in a row, or 404 | **quarantined** (set aside, re-checked later); listed on `/status` and in the admin panel with the error |
| Board suddenly returns 0 jobs | treated as a failure; existing jobs are not wiped |
| Your internet is down | detected; companies are not penalised, retry in 2 minutes |
| Database down | read-only standby takes over; the API serves the last cached answer (`meta.stale`) |
| Scraper crash | work is leased in the database (15 minutes) and picked up again; several workers can run safely |

**Rate limits and politeness.** Every HTTP request goes through a per-host gate: a minimum gap between requests (for example Greenhouse 60 ms, Amazon 400 ms), a shared cooldown when a host answers 429 or 503 (honours `Retry-After`, 15 s up to 10 min), per-source concurrency caps, and incremental detail-page fetching. A rate-limited company is rescheduled and not counted as a failure.

## Sources
**Company career pages (preferred, official):** Greenhouse, Lever, Ashby, SmartRecruiters, Workable (connector ready), Workday (Adobe, Intel, Micron, Broadcom, Applied Materials, Cadence, Motorola Solutions, Salesforce and more), Eightfold (Netflix, NVIDIA), Amazon.jobs, Jane Street, generic JSON/RSS feeds, sitemap/JSON-LD scraping (`web`) and Playwright (`browser`: Google, Meta, Apple, Microsoft, Citadel, Two Sigma, D. E. Shaw, ...).

**Aggregator APIs:** Remotive and Arbeitnow (no key), Adzuna, Jooble and The Muse (free keys, disabled until set). Careerjet was investigated and not integrated: it needs an approved affiliate account and the end user's IP on every request, which does not fit background crawling. Aggregator jobs are matched to their employer, and if the company's own site already lists the opening it is linked as an extra source instead of duplicated.

Add a company in `data/curated.json`; categories in `data/categories.json`; descriptions in `data/descriptions.json` (others come from Wikipedia). Per-source interval: `"refreshMinutes"`; key-gated source: `"requiresEnv"`. `npm run discover` probes public slug lists in `data/lists/` and writes live boards to `data/discovered.json`.

**Not integrated** (no public API; bot-protected or client-rendered): Oracle, Uber, Atlassian, Qualcomm, AMD, Arm, Texas Instruments, MediaTek, Synopsys, ASML, Flipkart, PhonePe, Zepto, Zerodha, Postman, BrowserStack, Juspay, Dream11, Quadeye, NK Securities, Audi, OnePlus, Nothing, OPPO, Vivo, Realme, Tesla, TCS, HCLTech, Tech Mahindra, Capgemini, Cognizant. If one of them publishes a feed later, add one line to `data/curated.json`.

**Known limitation:** some Workday tenants answer HTTP 429 to automated requests from certain networks. They retry automatically and are listed in the admin panel.

## API (open, CORS `*`, no key)
`/api/v1/jobs` accepts comma-separated multi-values for `category`, `level`, `employment`, `workMode`, `skill`, `source`, `domain` and `company`, plus `region`, `salaryMin`, `salaryCurrency`, `view` (`new`, `posted24`, `posted7`, `updated`, `internships`, `closing`) and `sort` (`newest`, `discovered`, `updated`, `closing`, `salary`).
Other endpoints: `/api/v1/jobs/{id}`, `/api/v1/companies`, `/api/v1/companies/{key}`, `/api/v1/insights`, `/api/v1/dashboard`, `/api/v1/stats`, `/api/v1/feed` (RSS), `/api/v1/openapi`, `/api/health`. Interactive docs at `/docs`.
