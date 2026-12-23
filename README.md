# Job Radar

Live jobs aggregated automatically from company career sites (MAANG, HFT/quant firms, thousands of others), with real closing dates, company profiles, an open API and AI tools.

## Run locally
```bash
docker compose up -d db          # Postgres
npm install && npx playwright install chromium
npm run db:init                  # schema + company sync
npm run worker                   # background scraper: hourly refresh, 5-min retry on failure
npm run dev                      # website + API on http://localhost:3000
```
`npm run ingest` does one full pass and exits. `npm run try -- google` debugs a single company.
Optional AI: set `ANTHROPIC_API_KEY` in `.env`.

## How it stays reliable
| Situation | Behaviour |
|---|---|
| Healthy company | refreshed every 60 min (`REFRESH_MINUTES`) |
| Fetch fails | retried after 5 min (3×), then exponential backoff up to 24 h |
| 10 failures in a row, or 404 | **quarantined** (set aside, re-checked later/weekly); listed on `/status` with the error |
| Board suddenly returns 0 jobs | treated as a failure — existing jobs are *not* wiped |
| Your internet is down | detected; companies are not penalised, retry in 2 min |
| Database down | worker backs off and keeps running; API serves last cached answer (`meta.stale`), UI shows saved results from the browser |
| Worker crash | work is leased in the DB (15 min) and picked up again; several workers can run safely |

## Rate limits & politeness
Every HTTP request goes through a per-host gate: minimum gap between requests (e.g. Greenhouse 60 ms, Amazon 400 ms), a shared cooldown when a host answers 429/503 (honours `Retry-After`, 15 s → 10 min exponential), per-source concurrency caps, and detail pages are fetched incrementally (only new jobs, capped per run). A rate-limited company is rescheduled and **not** counted as a failure. Career-page scrapers sleep between pages.

## Features
Filters (multi-select, combinable): company, category, domain (AI/ML, hardware, quant, data, DevOps, security), location/region (India vs international), work style, job type, level, skills, disclosed salary, posted/closing date, source. Discovery tabs: new on Radar, posted 24h/7d, recently updated, internships, closing soon. Both the posting date and the date Job Radar discovered a job are tracked. Company watchlist with in-app notifications, deadline reminders (7/3/1 days, only for real deadlines), rule-based recommendations with a relevance score and reasons, salary insights (`/insights`, disclosed salaries only), dashboard.
Skills extraction (~230 skills) and experience level (internship / entry / mid / senior / lead) on every job, filterable in UI and API; structured job descriptions; company logos (favicon of the company's own domain) and descriptions (curated → Wikipedia → company homepage → generated from postings); RSS for any search; saved/applied jobs in the browser; AI summary / resume fit / cover letter / Q&A (needs `ANTHROPIC_API_KEY`).

## Sources
**Company career pages (preferred, official):** Greenhouse, Lever, Ashby, SmartRecruiters, Workable (connector ready, no tracked company confirmed on it yet), Workday (NVIDIA, Adobe, Intel, Micron, Broadcom, Applied Materials, Cadence, Motorola Solutions, Salesforce ...), Eightfold (Netflix), Amazon.jobs, Jane Street, generic JSON/RSS feeds, sitemap/JSON-LD scraping (`web`) and Playwright (`browser`: Google, Meta, Apple, Microsoft, Citadel, Two Sigma, D. E. Shaw ...).
**Aggregator APIs:** Remotive and Arbeitnow (no key), Adzuna, Jooble and The Muse (free keys, see `.env.example`; disabled until the key is set). Careerjet was investigated and **not** integrated: it requires an approved affiliate account and the end user's IP/user-agent on every request, which does not fit background crawling.
Aggregator jobs are matched to the employer; if the company's own career site already lists the opening it is **linked as an extra source** (`job_sources`) instead of duplicated, and the company's own posting stays canonical.

Add a company in `data/curated.json`; categories in `data/categories.json`; descriptions in `data/descriptions.json` (others come from Wikipedia automatically). Per-source interval: `"refreshMinutes"`; key-gated source: `"requiresEnv"`.
`npm run discover` probes the public slug lists in `data/lists/` and writes live boards to `data/discovered.json`. `node scripts/probe-sources.mjs` checks which public ATS serves a company.

Closing dates and salaries are shown only when the source publishes them (API field, `validThrough`, or an explicit range in the description). Nothing is estimated.

### Companies that could not be integrated (no public API; their sites are bot-protected or client-rendered)
Oracle, Uber, Atlassian (endpoint returns an empty list), Qualcomm, AMD, Arm, Texas Instruments, MediaTek, Synopsys, ASML, Flipkart, PhonePe, Zepto, Zerodha, Postman, BrowserStack, Juspay, Dream11, Quadeye, NK Securities, Audi, OnePlus, Nothing, OPPO, Vivo, Realme, Tesla, TCS, HCLTech, Tech Mahindra, Capgemini, Cognizant. Each is verified against known Greenhouse/Lever/Ashby/SmartRecruiters/Workable/Workday endpoints; if one of them publishes a feed later, add one line to `data/curated.json`.

## API (open, CORS *, no key)
`/api/v1/jobs` (comma-separated multi-values: `category`, `level`, `employment`, `workMode`, `skill`, `source`, `domain`, `company`; plus `region`, `salaryMin`, `salaryCurrency`, `view`=new|posted24|posted7|updated|internships|closing, `sort`=newest|discovered|updated|closing|salary), `/api/v1/insights`, `/api/v1/dashboard`, `/api/v1/jobs/{id}`, `/api/v1/companies`, `/api/v1/companies/{key}`, `/api/v1/stats`, `/api/v1/feed` (RSS), `/api/v1/openapi`, `/api/health`. See `/docs`.

## Hosting
See **DEPLOYMENT.md** for the storage analysis, migration and hosting steps.
`docker compose --profile full up -d --build` runs db + web + worker. Any host with Postgres works: run `Dockerfile.web` as the web service and `Dockerfile.worker` as a always-on worker, sharing `DATABASE_URL`. Health check: `/api/health`.
The rate limiter is per-instance memory; add CDN/proxy limits when running several web instances.
