# API documentation

Free, read-only, no API key, CORS enabled for any origin. Fair use: about 120 requests per minute per IP. If you run your own deployment, replace `https://job-radar-lilac.vercel.app` with its address (the live page `/docs` shows the address of the site you are on).

Base URL: `https://job-radar-lilac.vercel.app/api/v1`

## Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/v1/jobs` | Search jobs. Params: q, company, category (maang\|hft\|big-tech\|ai\|fintech\|india), location, source, remote=1, skill (e.g. Python), level (internship\|entry\|mid\|senior\|lead), hasDeadline=1, closingWithinDays, postedWithinDays, status (open\|closed), sort (newest\|closing\|company), page, limit (≤100), ids (comma list). |
| `GET /api/v1/jobs/{id}` | One job with full description. |
| `GET /api/v1/companies` | Company directory. Params: q, category, page, limit. |
| `GET /api/v1/companies/{key}` | Company profile with description, locations and counts. |
| `GET /api/v1/skills` | Most common skills in open jobs; use the names as the skill filter. |
| `GET /api/v1/stats` | Totals: open jobs, companies, new in 24h, jobs with a closing date. |
| `GET /api/v1/feed` | RSS 2.0 of newest jobs. Accepts the same filters, e.g. ?category=hft&remote=1. |
| `POST /api/v1/ai` | AI helper (needs GEMINI_API_KEY on the server). Body: {jobId, task: summary\|fit\|ask\|cover, resume?, question?}. |
| `GET /api/v1/openapi` | OpenAPI 3 spec (import into Postman / generate clients). |
| `GET /api/health` | Health probe: 200 ok/degraded, 503 when the database is down. |

## Copy and paste examples

**curl: search jobs**

```bash
curl "https://job-radar-lilac.vercel.app/api/v1/jobs?category=hft&remote=1&closingWithinDays=30&sort=closing&limit=20"
```

**curl: one job**

```bash
curl "https://job-radar-lilac.vercel.app/api/v1/jobs/JOB_ID"
```

**curl: companies**

```bash
curl "https://job-radar-lilac.vercel.app/api/v1/companies?q=google&limit=10"
```

**curl: stats**

```bash
curl "https://job-radar-lilac.vercel.app/api/v1/stats"
```

**JavaScript (browser or Node 18+)**

```js
const res = await fetch("https://job-radar-lilac.vercel.app/api/v1/jobs?q=software engineer&category=maang&limit=20");
if (!res.ok) throw new Error((await res.json()).error?.message ?? res.status);
const { data, meta } = await res.json(); // meta: { total, page, limit, pages, stale }
for (const job of data) console.log(job.title, "-", job.company.name, job.url);
```

**Python (requests)**

```python
import requests

r = requests.get("https://job-radar-lilac.vercel.app/api/v1/jobs", params={"q": "data engineer", "remote": 1, "limit": 20}, timeout=30)
r.raise_for_status()
body = r.json()
for job in body["data"]:
    print(job["title"], "-", job["company"]["name"], job["url"])
print(body["meta"])
```

**Page through all results (JavaScript)**

```js
let page = 1, all = [];
while (true) {
  const r = await fetch(`https://job-radar-lilac.vercel.app/api/v1/jobs?category=ai&limit=100&page=${page}`);
  const { data, meta } = await r.json();
  all.push(...data);
  if (page >= meta.pages) break;
  page++;
  await new Promise((ok) => setTimeout(ok, 600)); // stay well under 120 requests/minute
}
console.log(all.length, "jobs");
```

**RSS feed (any reader)**

```text
https://job-radar-lilac.vercel.app/api/v1/feed?category=hft&remote=1
```

## Response notes

- `deadline` is only set when the company published a closing date or the description states one; otherwise `null`.
- Jobs are removed 28 days after they were first seen.
- `meta.stale: true` means the database was unreachable and the last known answer was served.
- Errors: `{ "error": { "code", "message" } }` with 400, 404, 429 or 503. On 429 wait and retry.
- OpenAPI 3 spec: `GET /api/v1/openapi` (import into Postman or generate clients).
