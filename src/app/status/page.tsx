import { getStatus } from "@/lib/query";
import { ago } from "@/lib/format";
export const dynamic = "force-dynamic";
export const metadata = { title: "System status" };

export default async function Status() {
  let s: Awaited<ReturnType<typeof getStatus>> | null = null;
  try { s = await getStatus(); } catch { /* DB down */ }
  if (!s) return <><h1>System status</h1><div className="banner warn">⚠ The database is unreachable. The site serves cached results where possible and recovers automatically.</div></>;
  const { summary: m, problems, worker } = s;
  return (
    <>
      <h1>System status</h1>
      <div className="stats">
        <div className="card"><b>{worker.alive ? "🟢 Fetching now" : worker.healthy ? "🟢 Waiting for the next weekly fetch" : "🔴 Overdue"}</b><div className="muted small">Scraper · last run {ago(worker.lastRun ?? worker.lastHeartbeat)}</div></div>
        <div className="card"><b>{m.healthy}</b><div className="muted small">healthy of {m.total} companies</div></div>
        <div className="card"><b>{m.retrying}</b><div className="muted small">retrying (again after 11 hours, then less often, up to weekly)</div></div>
        <div className="card"><b>{m.quarantined}</b><div className="muted small">quarantined (set aside, re-checked later)</div></div>
        <div className="card"><b>{m.pending}</b><div className="muted small">waiting for first fetch</div></div>
      </div>
      <h2>Problems</h2>
      {!problems.length ? <p className="muted">Nothing failing. 🎉</p> : (
        <table><thead><tr><th>Company</th><th>Source</th><th>State</th><th>Failures</th><th>Last error</th><th>Last OK</th><th>Next try</th></tr></thead>
          <tbody>{problems.map((p) => (
            <tr key={p.key}><td>{p.name}</td><td>{p.ats}</td><td>{p.quarantined ? "⛔ quarantined" : "🔁 retrying"}</td><td>{p.consecutive_failures}</td>
              <td className="small">{p.last_error}</td><td>{ago(p.last_success)}</td><td>{new Date(p.next_attempt) > new Date() ? `in ${Math.max(1, Math.round((+new Date(p.next_attempt) - Date.now()) / 60000))}m` : "due"}</td></tr>))}</tbody></table>)}
    </>
  );
}
