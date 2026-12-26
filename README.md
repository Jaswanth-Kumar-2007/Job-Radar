<p align="center"><img src="docs/banner.svg" alt="Job Radar" width="100%"></p>

<p align="center"><img src="docs/workflows.svg" alt="Which GitHub workflow runs when, and how they connect: Check schedule, Fetch jobs with nine jobs, then the logbook job with the emails" width="100%"></p>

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

**Every job. One radar.** Job Radar watches the career pages of about 2,000 companies (big tech, HFT and quant firms, hardware, Indian IT, startups) and refreshes them automatically about once a week (and tries again 12 hours later if a fetch fails). It shows real closing deadlines and salaries only when the employer published them, links duplicates across sources, and exposes everything through an open API.

![Landing page](docs/screenshots/01-landing.png)

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Architecture](#architecture)
- [Database layout and failover](#database-layout-and-failover)
- [Job lifecycle and cleanup](#job-lifecycle-and-cleanup)
- [Admin panel](#admin-panel)
- [How updates are kept running](#how-updates-are-kept-running)
  - [What each of the nine jobs does](#what-each-of-the-nine-jobs-does)
  - [What runs after the nine jobs](#what-runs-after-the-nine-jobs)
  - [Will it keep running for months?](#will-it-keep-running-for-months)
  - [companies.md](#companiesmd)
- [Company reviews, resume link, weekly email](#company-reviews-resume-link-weekly-email)
- [Email (Resend) and analytics (PostHog)](#email-resend-and-analytics-posthog)
- [Free-tier budget](#free-tier-budget)
- [Run locally](#run-locally)
- [Deploy](#deploy)
- [Configuration](#configuration)
- [How it stays reliable](#how-it-stays-reliable)
- [Sources](#sources)
- [API](#api-open-cors--no-key)
- [License](#license)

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
| **Scraper** | Node.js with `tsx`, per-site adapters, Playwright (headless Chromium) for sites without an API, run about once a week by GitHub Actions |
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
data/              curated companies, categories, descriptions, discovered boards, listed.json (companies from the two careers directories)
companies.md       the company list in two categories: the first is scanned first (see below)
LOGBOOK.md         one line per scan run, written by the workflow: finish day, companies fetched, next scan

docs/              banner and screenshots
.github/workflows/ schedule.yml (checks every 12 hours what is due), ingest.yml (the scrape, one round per week), sync-standby.yml (copy to the standby after a scrape)
```

## Architecture
```mermaid
flowchart LR
  subgraph Sources["Company career sites and aggregators"]
    ATS["Greenhouse / Lever / Ashby / Workday ..."]
    BR["Browser-scraped sites<br/>(Google, Meta, NVIDIA ...)"]
    AGG["Aggregator APIs<br/>(Remotive, Arbeitnow ...)"]
  end

  GH["GitHub Actions<br/>scraper, about once a week"]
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
  JOBS -.->|"mirror after each scrape"| JSB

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
  Open --> Closed: employer removed it, or not seen for 27 days
  Closed --> Deleted: 3 days after the deadline
  Closed --> Deleted: 30 days after last seen
  Open --> Deleted: 28 days after first discovered (max age)
  Deleted --> [*]
  Open --> Open: saved or applied jobs are never deleted
```

| Rule | What happens |
|---|---|
| **Deadline passed** | Hidden immediately, deleted 3 days later. Jobs with an already-passed deadline are never stored again. |
| **Employer removed the job** | Closed when it disappears from a complete scrape or is unseen for 27 days; deleted 30 days after it was last seen. |
| **Maximum age** (`JOB_MAX_AGE_DAYS`, default 28, `0` turns it off) | A job is removed 28 days (cut-off 27.5 days, so none survives the 28th day) after we first discovered it, even if still listed. Its id is remembered for `JOB_TOMBSTONE_DAYS` (180) so it does not come back as a "new" job. |
| **Saved or applied jobs** | Never deleted by any rule. |

Because the very first scrape finds every job at once, all of those jobs reach the age limit on the same day, so expect a large drop then. The admin panel shows this forecast ahead of time.

## Admin panel
`/admin` is visible to users listed in `ADMIN_EMAILS` or promoted with `npm run make-admin -- you@example.com password`. It has four tabs:

| Tab | What you can do |
|---|---|
| **Overview** | Scraper status (fetching now or idle, last run, when the next fetch is expected), companies fetched OK and failed, which database is serving. **Fetch data now** marks every source as due and starts the scraper workflow on GitHub immediately (needs `GITHUB_REPO` and `GITHUB_DISPATCH_TOKEN`; otherwise the next 12-hour check picks it up). Also "retry failing only", per-source fetch, and the problems list with the last error. |
| **Overview, Data retention** | The rules above, open and closed counts, jobs with real deadlines, jobs closing this week, database size, a 30-day removal forecast, the last cleanup result and a **Run cleanup now** button. |
| **Users** | Search accounts, see joined date, last login, saved, applied and followed counts. Make or remove admin, sign a user out everywhere, delete an account. |
| **Companies** | The current week of the 4-week plan, and how many companies were **scanned OK** this round, have an **issue** (the real error is shown) or were **not scanned** (never reached or left off) (click a number to list them), and a **Last fetch run** box: how many companies that run fetched, how many failed and why, how many asked us to slow down, jobs seen and minutes taken, plus the earlier runs. Fetching is automatic, one round per week; **Fetch all now** and **Retry the failed ones now** are there for when you want it sooner. Below that, every tracked company with source, job count, state and last error: filter by source or state, fetch one now, enable or disable. |
| **Jobs** | Search any job by title or company, close, reopen or delete it. A deleted job is remembered so the scraper does not add it back. |

## How updates are kept running

<p align="center"><img src="docs/how-it-works.svg" alt="How the scraper and the schedule work: triggers, nine parallel jobs, the database, the 4-week rotation and the four states of a company" width="100%"></p>

<p align="center"><img src="docs/schedule-timing.svg" alt="Fetch timing: the twice-daily check, the Vercel and hourly keep-alive calls, one scan round of nine jobs, and the 4-week rotation" width="100%"></p>

**In plain words.** A cron job on GitHub Actions wakes up twice a day and asks the database one question: is this week's scan round due? If yes it starts nine scraper jobs at the same time. Each job takes companies from the database (first category first), downloads their public job lists, and saves the jobs. A job older than 28 days is deleted. When all jobs end, one more job writes a line into [LOGBOOK.md](LOGBOOK.md) and updates the admin panel: the day the scan finished, how many companies were fetched, and the day of the next scan. Vercel Cron and an optional hourly ping watch GitHub and restart the scan if it ever stops (for example when GitHub switches a schedule off after 60 days).

**Companies that cannot be scanned.** Some companies publish no public job feed, or block automated requests. They are marked in [companies.md](companies.md) with `[not possible: reason]` after their name (71 of the 150 first-category companies at the last full check: bot blocks, removed pages, or JavaScript-only sites with no feed or sitemap). The scan skips them (an admin can still force one) and the admin panel lists them as "not possible" instead of showing the same error every week.

Companies are scanned in **weekly rounds that repeat every 4 weeks**, counted from the day of the first scan:

| Week | Pass | Who is scanned |
|---|---|---|
| 1 | full | every company not yet scanned this week: first category first, then second, until the run's time budget ends. The rest are left off |
| 2 | leftover | only what week 1 did not get done (it failed, or was left off): first category first, then second |
| 3 | full | like week 1 |
| 4 | leftover | like week 2 |

A company that fails is **not** retried in the same week: the next pass starts with it. The categories are never shown to users; they are stored as `companies.tier` and only set the scan order. Jobs first seen 28 days ago are removed, which is why every company gets a full pass at least every 14 days. The admin panel (Companies tab) shows the week, the pass, and per company: **scanned OK**, **issue** (with the actual error) or **not scanned** (never reached, or left off). If a whole run breaks, it is started again 12 hours later and only does what has not been tried this week.

### What each of the nine jobs does
"Fetch jobs" ([ingest.yml](.github/workflows/ingest.yml)) starts these nine jobs at the same time. They all read and write the same database. Each takes its own share of the companies, so no company is fetched twice.

| # | Job | What it fetches | Share | What it does besides |
|---|---|---|---|---|
| 1 | **main** | Companies on plain JSON/HTML APIs (Greenhouse, Lever, Ashby, SmartRecruiters, listed pages, sitemaps and so on) | quarter 0 of 4 | The only job that also syncs the company list from `companies.md`, cleans up (removes closed and 28-day-old jobs), stamps "last run", and closes the round (`next_scan_at`) when nothing broke |
| 2 | **api-1** | Same kind of companies as main | quarter 1 of 4 | Fetch only |
| 3 | **api-2** | Same | quarter 2 of 4 | Fetch only |
| 4 | **api-3** | Same | quarter 3 of 4 | Fetch only |
| 5 | **workday-0** | Companies on Workday career sites (`*.myworkdayjobs.com`), slowly, 3 at a time, because Workday throttles quickly | third 0 of 3 | Fetch only |
| 6 | **workday-1** | Workday | third 1 of 3 | Fetch only |
| 7 | **workday-2** | Workday | third 2 of 3 | Fetch only |
| 8 | **browser-0** | Companies whose job list only appears in a real browser (JavaScript pages). Installs Chromium (Playwright) | half 0 of 2 | Fetch only |
| 9 | **browser-1** | Browser companies | half 1 of 2 | Fetch only |

Why split like this: Workday needs a gentle pace and browser pages need Chromium, so they cannot share a job with the fast API companies. A job that fails does not stop the others (`fail-fast: false`). Each job stops starting new companies after 45 minutes and the rest is picked up by the next pass.

Each company has one fetch type in the database, so it is fetched by exactly one kind of job. A company that is listed on more than one route (for example a company with both a Workday site and a browser page) is scanned through the one stored for it.

### What runs after the nine jobs
When all nine have finished, the tenth job, **logbook**, runs once:
1. writes one line to [LOGBOOK.md](LOGBOOK.md) and saves the round summary for the admin panel;
2. sends the **scan report** email to `ADMIN_ALERT_EMAIL` (falls back to `WEEKLY_REPORT_TO`), then the admin company report for the companies and skills picked in Admin and, only if `USER_EMAILS=on`, the user digests. If the scan report could not be sent, this step shows a warning with the reason;
3. commits LOGBOOK.md.

Finally the **standby** job calls **Sync standby database**, which copies the jobs from Neon to the TiDB standby, so every scan is followed by a copy in the same run. **Check schedule** is only the safety net: it starts the copy again if a scrape finished and no good copy followed.

### Will it keep running for months?
Three independent things start the scan, and none of them depends on you doing anything:
1. **GitHub Actions `schedule.yml`** checks twice a day whether the weekly round is due. GitHub switches scheduled workflows off after 60 days without repository activity.
2. **Vercel Cron** (`vercel.json`, daily) calls `/api/cron/keepalive`, which asks GitHub whether a run succeeded in the last 8 days. If not, it **re-enables** the switched-off workflows and starts the scan. This is what brings the schedule back after the 60-day switch-off.
3. **cron-job.org** (optional, hourly) calls the same link, in case Vercel's daily call is skipped.

The round calendar is computed from the date of the first scan (`meta.scan_cycle_start`), so a missed week does not break the 4-week pattern: the next run simply works on whatever week it is. Setup needed for this to work: `GITHUB_REPO` and `GITHUB_DISPATCH_TOKEN` on Vercel (fine-grained token, Actions read and write). The token expires on the date you chose when you created it, so set a long expiry and renew it before then; without a valid token layer 2 and 3 do nothing and only layer 1 is left. Check `/api/cron/keepalive` once a month: `action: "fresh"` means all is well, `"no-token"` or `"failed"` means the token needs attention.

### companies.md
[companies.md](companies.md) lists every company in two categories. The **First category** (150 companies from the careers directories, mostly large employers, quant firms and well-known startups) is read by the scraper and gets scanned first; every company not listed there is in the second category. To promote a company, add a line ``- Name — `ats:slug` `` under "First category". New companies that were not in the database yet are defined in `data/listed.json`. Some of them use a sitemap (`sitemap` and `linkPattern` in the definition: the scraper reads the job pages the site lists and takes their JobPosting data; this is how ABB, Cisco, BlackRock and Bank of America are fetched). Others use the generic `web` source, which only works for sites that publish job data in their HTML; the admin panel shows the error for the ones that do not work yet.

 GitHub's own schedule is often late and sometimes skipped, so two layers watch each other and only one place decides when to start.

```mermaid
flowchart TD
  T["1. Check schedule (schedule.yml)<br/>GitHub Actions, every 12 hours<br/>08:07 and 20:07 IST (02:37 and 14:37 UTC)"] --> Q{"Is the weekly round due?<br/>(next_scan_at, or an admin forced a fetch)"}
  Q -->|"no"| N(["Nothing to do"])
  Q -->|"a run is queued or running,<br/>or started in the last 6 hours"| N
  Q -->|"yes"| A["Fetch jobs (ingest.yml)<br/>3 parallel jobs, about 30 minutes"]
  V["2. Vercel Cron (daily)<br/>and cron-job.org (hourly)"] --> K{"/api/cron/keepalive<br/>no good run for 8 days,<br/>or the last run failed 12+ hours ago?"}
  K -->|"no"| N
  K -->|"yes: re-enable and start"| A
  A --> OK(["Fresh jobs. The run is saved to the admin panel"])
  A -->|"finished"| S["Sync standby database<br/>started by the next check or ping"]
```

| Layer | Who | When | What it does |
|---|---|---|---|
| 1 (first choice) | **GitHub Actions** `schedule.yml` ("Check schedule") | every 12 hours | starts `ingest.yml` when a company is due, and `sync-standby.yml` when a scrape finished after the last copy |
| 2 | **Vercel Cron** (`vercel.json`) | once a day (free plan limit) | calls `/api/cron/keepalive` |
| 3 | **cron-job.org** (free, external) | every hour | calls `/api/cron/keepalive` |

`ingest.yml` and `sync-standby.yml` have no schedule of their own. Earlier, `ingest.yml` ran on its own schedule while the keep-alive link also started it, so when GitHub delayed its schedule the data was fetched twice in a row, and the daily standby copy never ran at all because GitHub skipped it.

**How the weekly rounds work** (settings in `ingest.yml`; the plan itself is `src/lib/scanPlan.ts`)
- A round is one week long, counted from the first scan (`meta.scan_cycle_start`). A company counts as scanned for the round when its last successful fetch is newer than the round's cover date: the start of this week in a full pass, the start of last week in a leftover pass. A manual fetch of one company counts too.
- A company that fails is not tried again in the same week. It keeps its error (shown in the admin panel) and is first in line in the next pass. Live feeds with their own `refreshMinutes` (Remotive, Arbeitnow, ...) keep their short interval. After ten failures in a row the company is quarantined, which only means it is shown separately; it is still tried in every pass.
- A run where more companies failed than succeeded (a sign of a network or blocking problem) ends as **failed** in GitHub; it does not close the round (`meta.next_scan_at`), so the next check starts a new run 12 hours later, which only does what has not been tried this week. A manual "Fetch now" never closes the round.
- The check asks the jobs database one tiny question ("is the round due, or did an admin force a fetch?"). That wakes Neon for a few minutes twice a day. If the database cannot be reached from GitHub, the check uses GitHub's run history instead and starts a run when none succeeded in the last 164 hours (6 days 20 hours). It needs the repository secret `JOBS_DATABASE_URL` (or `DATABASE_URL` if you use one database).

`/api/cron/keepalive` is safe to call as often as you like. It reads GitHub's own run history, so the ping never wakes the jobs database. It does nothing if a run succeeded within the last 8 days (`KEEPALIVE_STALE_MINUTES=11520`), if a run is already queued or in progress, or if it started one in the last 20 minutes (12 hours after a failed run). Otherwise it re-enables the workflow and starts it. It also starts the standby copy when one is due, and switches "Check schedule" back on if GitHub turned it off after 60 idle days. It answers with JSON such as `{"action":"fresh","ageMinutes":2100,"standby":"up-to-date"}`; the other actions are `dispatched`, `running`, `recent-dispatch`, `no-token` and `failed`.

**Set up (once)**
1. Vercel, Settings, Environment Variables: `GITHUB_REPO` = `owner/name`, and `GITHUB_DISPATCH_TOKEN` = a fine-grained GitHub token for this repo only with **Actions: Read and write**. Redeploy.
2. Optional: set `CRON_SECRET` on Vercel (any long random string). The endpoint then rejects calls without `Authorization: Bearer <secret>`.
3. Vercel Cron needs no setup: it is declared in `vercel.json` and appears under Settings, Cron Jobs after a production deploy.
4. cron-job.org: create an account, then **Create cronjob**.
   - URL: `https://job-radar-lilac.vercel.app/api/cron/keepalive`
   - Schedule: every 1 hour
   - Request method: GET
   - If you set `CRON_SECRET`: Advanced, Headers, add `Authorization` = `Bearer <secret>`
   - Enable "Save responses" while testing, and run it once with **Test run**; you should see `"action":"fresh"` or `"dispatched"`.

The Companies tab shows what the last runs did (fetched, failed, slowed down). **Fetch data now** on the Overview tab, or **Fetch all now** on the Companies tab, starts a run immediately.

## Company reviews, resume link, weekly email
- **Ratings and reviews:** every company page has a 1 to 5 star rating with a breakdown and written reviews (`/api/v1/companies/{key}/reviews`). Logged-in users write one review per company and can edit or delete it; reviewers show as first name only; admins can remove a review.
- **Resume:** jobs and the footer link to the resume builder. Set `NEXT_PUBLIC_RESUME_BUILDER_URL` to its live address (default: its GitHub repository).
- **Weekly matching jobs by email (Resend):** at the end of each weekly scan round, users who confirmed their email (Profile, "Send the confirmation link") and switched on the option get one email with the matching jobs found that round. The scan timing is unchanged: weeks 1 and 3 scan everything, weeks 2 and 4 retry what failed, jobs older than 28 days are deleted.

## Email (Resend) and analytics (PostHog)
Both are optional and off until their keys are set.

**Resend** sends these emails, all after a scan round and all in India time (IST). Only the first and third are on by default:
- **To the site owner** (`ADMIN_ALERT_EMAIL`): a neat report of the round: companies fetched, failures, jobs seen, open jobs, companies with an issue, the next scan date, and the first failing companies with their error. A separate warning goes out at once if a run breaks.
- **To every user** (off by default: set `USER_EMAILS=on` on Vercel and in the GitHub secrets, and verify a domain in Resend) at the address they log in with: a weekly email with the jobs that match the companies, roles and stack they chose in their profile (the same matches as the alerts in the website), plus deadline reminders and news from followed companies. Signup turns it on and sends a "confirm your email" link; nothing else is sent until the address is confirmed, and every email has a one-click "Stop these emails" link. At most one per 6 days.
- **The admin company report** below.
1. Create an API key at resend.com (API Keys, "Sending access") and put it in `.env` as `RESEND_API_KEY`. Never paste it into chat or commit it.
2. `EMAIL_FROM` (optional): an address on a domain verified in Resend. Empty means `Job Radar <onboarding@resend.dev>`, which Resend only delivers to the email address of your own Resend account; to email other people (users, other admin addresses) verify a domain in Resend.
3. `ADMIN_ALERT_EMAIL`: your address (comma separated for several).
4. Add the same three as GitHub repository secrets (`RESEND_API_KEY`, `EMAIL_FROM`, `ADMIN_ALERT_EMAIL`) so the scheduled scan can send, and on Vercel so the test button works. Check it with `POST /api/admin/test-email` as an admin.

**Weekly report for the companies you pick.** In **Admin, Weekly report** the admin chooses companies, the skills that matter (for example `python, react`) and who receives the email. After each scan round the last GitHub Actions job (`scripts/weekly-report.ts`) emails the new jobs from those companies in the last 8 days, and when skills are set only the jobs that mention one of them, with the matched skills shown. It sends at most once per 6 days, and **Send a report now** sends one immediately. The default recipient is `WEEKLY_REPORT_TO`. The settings are stored in the database (`meta.weekly_report`), not in the code. With the `onboarding@resend.dev` test sender Resend only delivers to the email address of your own Resend account; to send to any other address, verify a domain in Resend and use an address on it as `EMAIL_FROM`.

**Sentry** (error tracking, optional): create a project at sentry.io (platform Next.js), copy its DSN, and set `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` on Vercel, then redeploy. Without the DSN nothing is sent. Page crashes and server errors are reported; no performance tracing and no personal data are sent.

All variable names for Vercel are listed in [.env.vercel.example](.env.vercel.example) (names only, no values).

**PostHog** records page views only (no session recording, no typed text, Do Not Track respected, nothing from `/admin`). In PostHog open Project settings, copy the Project API key (`phc_...`), and set `NEXT_PUBLIC_POSTHOG_KEY` and `NEXT_PUBLIC_POSTHOG_HOST` (`https://eu.i.posthog.com` or `https://us.i.posthog.com`) in `.env` and on Vercel, then redeploy (they are baked in at build time). The key is public by design.

## Free-tier budget
The monthly allowances of free plans decide the schedule. The scraper runs **about once a week** (one run of about 30 minutes, plus short retry runs for the companies that failed), not hourly.

| Service | Free allowance (check the plan page, it changes) | How the project stays inside it |
|---|---|---|
| **Neon** (jobs database) | 100 compute hours a month, 1 GB storage; the compute sleeps after 5 idle minutes | Hourly runs would keep it awake about 70 percent of the month. A weekly run of about 30 minutes, a few short retry runs and two tiny "is anything due?" questions a day keep it awake roughly 10 hours of the 100. The keep-alive ping reads GitHub, not Neon. |
| **Supabase** (accounts) | 500 MB; projects pause after about a week without activity | The keep-alive ping runs `SELECT 1` on both accounts databases, so neither pauses. |
| **Upstash Redis** | 500,000 commands a month | Everything works without it; when it is full the site just queries the database more. |
| **GitHub Actions** | unlimited minutes for public repositories | Three parallel jobs per run. Keep the repository public. |
| **Vercel Hobby** | cron once a day, non-commercial use | The keep-alive is also called by cron-job.org. |
| **TiDB** (jobs standby) | monthly request units | one copy a week, right after the scrape (everything changed in the last 200 hours) |

To see how much of the Neon allowance a month used, open Neon, Billing, Usage. If you are well under after a month and want fresher data, lower `REFRESH_MINUTES` in `ingest.yml` (for example `1380` for daily, a little under the interval) and `KEEPALIVE_STALE_MINUTES` to match (`2880` for daily). The 12-hour check then starts a run whenever companies are due.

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
| `schedule.yml` | every 12 hours | decides what is due: starts `ingest.yml` (once per weekly round, or 12 hours after a failed run) and `sync-standby.yml` (after a scrape) |
| `ingest.yml` | started by the check, the keep-alive link or the admin's "Fetch data now" | scrape sources, close and delete old jobs, create notifications; runs as 3 parallel jobs (below) |

**Parallel scraping.** One run is split over three GitHub jobs, each on its own machine and IP address: **main** (every source except Workday, plus company sync, cleanup, notifications and the "last run" stamp), **workday-0** and **workday-1** (half of the Workday companies each). Workday limits requests per IP, so spreading them over two IPs and pacing them through one shared gate (`WORKDAY_GAP_MS`) cuts the HTTP 429 errors and finishes sooner. Jobs claim companies through database leases, so none is fetched twice. The work split is set with `ONLY_ATS`, `SKIP_ATS` and `SHARD` (for example `0/2`) in `scripts/cron-run.ts`'s environment; with none of them set, one process does everything, as before.
| `sync-standby.yml` | started after each scrape | make the TiDB standby match Neon: add missing jobs, update closed ones, remove deleted ones, copy the "also listed on" links; fails (and is retried after 12 hours) if the two still differ |

**Self-healing:** see [How updates are kept running](#how-updates-are-kept-running).

Docker alternative: `docker compose --profile full up -d --build` runs the database, web app and an always-on worker. `Dockerfile.web` and `Dockerfile.worker` work on any host with Postgres.

## Configuration
Copy `.env.example` for local use. For hosting, the variable **names** are listed in [.env.vercel.example](.env.vercel.example) (Vercel) and [.env.github.example](.env.github.example) (GitHub Secrets). Both hold names only: copy each to `.env.vercel` / `.env.github` (git-ignored), fill in the values there, and paste them into Vercel or GitHub. Never commit values.

**Which database is which:** `DATABASE_URL` = accounts (Supabase), `JOBS_DATABASE_URL` = jobs (Neon), `JOBS_FALLBACK_URLS` = jobs standby (TiDB Cloud), `DATABASE_FALLBACK_URLS` = accounts standby. The scraper and the site must use the same `JOBS_DATABASE_URL`, so set it in both Vercel and GitHub Secrets. The **Sync standby database** workflow copies the jobs to the TiDB standby after a scrape (needs the `TIDB_FALLBACK_URL` secret). The important settings:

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
| `RESEND_API_KEY`, `EMAIL_FROM` | email through Resend; `EMAIL_FROM` is optional (default `Job Radar <onboarding@resend.dev>`, which only delivers to the Resend account owner) |
| `ADMIN_ALERT_EMAIL`, `WEEKLY_REPORT_TO` | who gets the scan report and warnings, and who gets the admin company report |
| `USER_EMAILS` | `on` turns on the weekly email to users (default off) |
| `NEXT_PUBLIC_POSTHOG_KEY`, `NEXT_PUBLIC_POSTHOG_HOST` | PostHog analytics (public values, baked in at build time) |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | Sentry error tracking (server and browser) |

## How it stays reliable
| Situation | Behaviour |
|---|---|
| Healthy company | scanned in the weekly rounds (weeks 1 and 3 full, weeks 2 and 4 leftovers); live feeds on their own interval |
| Fetch fails | not retried the same week; first in the next pass (the local worker follows the same plan). The error is shown in the admin panel |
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
Full reference with copy-and-paste examples (curl, JavaScript, Python): [API_DOCUMENTATION.md](API_DOCUMENTATION.md), and the live page `/docs` with a Copy button on every example.

`/api/v1/jobs` accepts comma-separated multi-values for `category`, `level`, `employment`, `workMode`, `skill`, `source`, `domain` and `company`, plus `region`, `salaryMin`, `salaryCurrency`, `view` (`new`, `posted24`, `posted7`, `updated`, `internships`, `closing`) and `sort` (`newest`, `discovered`, `updated`, `closing`, `salary`).
Other endpoints: `/api/v1/jobs/{id}`, `/api/v1/companies`, `/api/v1/companies/{key}`, `/api/v1/insights`, `/api/v1/dashboard`, `/api/v1/stats`, `/api/v1/feed` (RSS), `/api/v1/openapi`, `/api/health`. Interactive docs at `/docs`.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Jaswanth Kumar.
