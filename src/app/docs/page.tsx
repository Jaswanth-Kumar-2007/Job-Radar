import CopyCode from "@/components/CopyCode";
export const metadata = { title: "API documentation" };

const rows: [string, string][] = [
  ["GET /api/v1/jobs", "Search jobs. Params: q, company, category (maang|hft|big-tech|ai|fintech|india), location, source, remote=1, skill (e.g. Python), level (internship|entry|mid|senior|lead), hasDeadline=1, closingWithinDays, postedWithinDays, status (open|closed), sort (newest|closing|company), page, limit (\u2264100), ids (comma list)."],
  ["GET /api/v1/jobs/{id}", "One job with full description."],
  ["GET /api/v1/companies", "Company directory. Params: q, category, page, limit."],
  ["GET /api/v1/companies/{key}", "Company profile with description, locations and counts."],
  ["GET /api/v1/skills", "Most common skills in open jobs; use the names as the skill filter."],
  ["GET /api/v1/stats", "Totals: open jobs, companies, new in 24h, jobs with a closing date."],
  ["GET /api/v1/feed", "RSS 2.0 of newest jobs. Accepts the same filters, e.g. ?category=hft&remote=1."],
  ["POST /api/v1/ai", "AI helper (needs GEMINI_API_KEY on the server). Body: {jobId, task: summary|fit|ask|cover, resume?, question?}."],
  ["GET /api/v1/openapi", "OpenAPI 3 spec (import into Postman / generate clients)."],
  ["GET /api/health", "Health probe: 200 ok/degraded, 503 when the database is down."],
];

const examples: [string, string][] = [
  ["curl: search jobs", "curl \"{{BASE}}/api/v1/jobs?category=hft&remote=1&closingWithinDays=30&sort=closing&limit=20\""],
  ["curl: one job", "curl \"{{BASE}}/api/v1/jobs/JOB_ID\""],
  ["curl: companies", "curl \"{{BASE}}/api/v1/companies?q=google&limit=10\""],
  ["curl: stats", "curl \"{{BASE}}/api/v1/stats\""],
  ["JavaScript (browser or Node 18+)", "const res = await fetch(\"{{BASE}}/api/v1/jobs?q=software engineer&category=maang&limit=20\");\nif (!res.ok) throw new Error((await res.json()).error?.message ?? res.status);\nconst { data, meta } = await res.json(); // meta: { total, page, limit, pages, stale }\nfor (const job of data) console.log(job.title, \"-\", job.company.name, job.url);"],
  ["Python (requests)", "import requests\n\nr = requests.get(\"{{BASE}}/api/v1/jobs\", params={\"q\": \"data engineer\", \"remote\": 1, \"limit\": 20}, timeout=30)\nr.raise_for_status()\nbody = r.json()\nfor job in body[\"data\"]:\n    print(job[\"title\"], \"-\", job[\"company\"][\"name\"], job[\"url\"])\nprint(body[\"meta\"])"],
  ["Page through all results (JavaScript)", "let page = 1, all = [];\nwhile (true) {\n  const r = await fetch(`{{BASE}}/api/v1/jobs?category=ai&limit=100&page=${page}`);\n  const { data, meta } = await r.json();\n  all.push(...data);\n  if (page >= meta.pages) break;\n  page++;\n  await new Promise((ok) => setTimeout(ok, 600)); // stay well under 120 requests/minute\n}\nconsole.log(all.length, \"jobs\");"],
  ["RSS feed (any reader)", "{{BASE}}/api/v1/feed?category=hft&remote=1"],
];

export default function Docs() {
  return (
    <>
      <h1>API documentation</h1>
      <p>Free, read-only, no API key, CORS enabled for any origin. Fair use: about 120 requests/minute per IP. Please cache responses and link back to the original apply URL. Every code block has a <b>Copy</b> button, and the copied code already contains this site&apos;s address.</p>
      <h2>Base URL</h2>
      <CopyCode code="{{BASE}}/api/v1" />
      <h2>Endpoints</h2>
      <table><thead><tr><th>Endpoint</th><th>Description</th></tr></thead><tbody>{rows.map(([e, d]) => <tr key={e}><td><code>{e}</code></td><td>{d}</td></tr>)}</tbody></table>
      <h2>Copy and paste examples</h2>
      {examples.map(([label, code]) => <CopyCode key={label} label={label} code={code} />)}
      <h2>Response notes</h2>
      <ul>
        <li><code>deadline</code> is only set when the company published a closing date or the description states one; otherwise it is <code>null</code> (the job stays open until it disappears from the company site).</li>
        <li>Jobs are removed 28 days after they were first seen, so a job never stays in the API longer than that.</li>
        <li><code>meta.stale: true</code> means the database was unreachable and the last known answer was served.</li>
        <li>Errors: <code>{`{ "error": { "code", "message" } }`}</code> with 400/404/429/503. On 429 wait and retry.</li>
      </ul>
      <p><a href="/api/v1/openapi">OpenAPI spec</a> · <a href="/api/v1/feed">RSS feed</a></p>
    </>
  );
}
