export const metadata = { title: "Open API" };

const rows: [string, string][] = [
  ["GET /api/v1/jobs", "Search jobs. Params: q, company, category (maang|hft|big-tech|ai|fintech|india), location, source, remote=1, skill (e.g. Python), level (internship|entry|mid|senior|lead), hasDeadline=1, closingWithinDays, postedWithinDays, status (open|closed), sort (newest|closing|company), page, limit (≤100), ids (comma list)."],
  ["GET /api/v1/jobs/{id}", "One job with full description."],
  ["GET /api/v1/companies", "Company directory. Params: q, category, page, limit."],
  ["GET /api/v1/companies/{key}", "Company profile with description, locations and counts."],
  ["GET /api/v1/skills", "Most common skills in open jobs; use the names as the skill filter."],
  ["GET /api/v1/stats", "Totals: open jobs, companies, new in 24h, jobs with a closing date."],
  ["GET /api/v1/feed", "RSS 2.0 of newest jobs. Accepts the same filters, e.g. ?category=hft&remote=1."],
  ["POST /api/v1/ai", "AI helper (needs ANTHROPIC_API_KEY on the server). Body: {jobId, task: summary|fit|ask|cover, resume?, question?}."],
  ["GET /api/v1/openapi", "OpenAPI 3 spec (import into Postman / generate clients)."],
  ["GET /api/health", "Health probe: 200 ok/degraded, 503 when the database is down."],
];

export default function Docs() {
  return (
    <>
      <h1>Open API</h1>
      <p>Free, read-only, no API key, CORS enabled for any origin. Fair use: about 120 requests/minute per IP. Please cache responses and link back to the original apply URL.</p>
      <table><thead><tr><th>Endpoint</th><th>Description</th></tr></thead><tbody>{rows.map(([e, d]) => <tr key={e}><td><code>{e}</code></td><td>{d}</td></tr>)}</tbody></table>
      <h2>Examples</h2>
      <pre className="code">{`# Remote quant/HFT jobs closing within 30 days
curl "/api/v1/jobs?category=hft&remote=1&closingWithinDays=30&sort=closing"

# JavaScript
const r = await fetch("/api/v1/jobs?q=software engineer&category=maang&limit=20");
const { data, meta } = await r.json();   // meta: { total, page, limit, pages, stale }`}</pre>
      <h2>Response notes</h2>
      <ul>
        <li><code>deadline</code> is only set when the company published a closing date or the description states one; otherwise it is <code>null</code> (the job stays open until it disappears from the company site).</li>
        <li><code>meta.stale: true</code> means the database was unreachable and the last known answer was served.</li>
        <li>Errors: <code>{`{ "error": { "code", "message" } }`}</code> with 400/404/429/503.</li>
      </ul>
      <p><a href="/api/v1/openapi">OpenAPI spec</a> · <a href="/api/v1/feed">RSS feed</a></p>
    </>
  );
}
