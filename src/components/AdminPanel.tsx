"use client";
import RunLoader from "@/components/RunLoader";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/format";

type Src = { ats: string; sources: number; healthy: number; failing: number; jobs: number | null; last_success: string | null };
type Prob = { key: string; name: string; ats: string; quarantined: boolean; consecutive_failures: number; last_error: string | null; last_success: string | null; next_attempt: string };
type Ov = { worker: { alive: boolean; lastHeartbeat: string | null }; summary: { total: number; healthy: number; retrying: number; quarantined: number; pending: number }; problems: Prob[]; sources: Src[]; dueNow: number; users: number; db: { using: string; primaryDownUntil: string | null; lastError: string | null } };

export default function AdminPanel() {
  const [ov, setOv] = useState<Ov | null>(null), [err, setErr] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => fetch("/api/admin/overview", { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error ?? "Failed"); return r.json(); }).then((j) => { setOv(j); setErr(null); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  async function reload(body: object, label: string, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true); setMsg(null);
    const r = await fetch("/api/admin/reload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setMsg(r?.ok ? `${label}: ${j.queued} source(s) queued. The worker starts fetching within seconds.` : `Couldn’t queue: ${j.error ?? "server unreachable"}`);
    setBusy(false); load();
  }

  if (err) return <div className="banner warn">{err}</div>;
  if (!ov) return <RunLoader label="Loading admin data…" />;
  return (
    <div className="admin">
      <h1>Admin</h1>
      <div className="stats">
        <div className="stat"><b>{ov.worker.alive ? "Running" : "Not running"}</b><span>worker · last beat {ago(ov.worker.lastHeartbeat)}</span></div>
        <div className="stat"><b>{ov.summary.healthy} / {ov.summary.total}</b><span>sources healthy</span></div>
        <div className="stat"><b>{ov.summary.retrying + ov.summary.quarantined}</b><span>failing or quarantined</span></div>
        <div className="stat"><b>{ov.dueNow}</b><span>due for fetch right now</span></div>
        <div className="stat"><b>{ov.db.using === "primary" ? "Primary" : "Fallback"}</b><span>database in use{ov.db.lastError ? ` · ${ov.db.lastError.slice(0, 40)}` : ""}</span></div>
        <div className="stat"><b>{ov.users}</b><span>users</span></div>
      </div>

      <div className="card">
        <h2>Fetch again</h2>
        <p className="muted small">Marks sources as due; the always-on worker fetches them (respecting each site’s rate limits), so a full reload takes a while.</p>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <button className="btn primary" disabled={busy} onClick={() => reload({ scope: "all" }, "Reload all", "Re-fetch every source now? This queues all sources at once and may take a long time.")}>Reload all</button>
          <button className="btn" disabled={busy} onClick={() => reload({ scope: "failing" }, "Retry failing")}>Retry failing only</button>
          {!ov.worker.alive && <span className="warn small">The worker is not running, so nothing will be fetched until it is started (npm run worker).</span>}
        </div>
        {msg && <p className="ok">{msg}</p>}
      </div>

      <h2>Sources</h2>
      <table><thead><tr><th>Source</th><th>Companies</th><th>Healthy</th><th>Failing</th><th>Jobs</th><th>Last success</th><th /></tr></thead>
        <tbody>{ov.sources.map((s) => (
          <tr key={s.ats}><td>{s.ats}</td><td>{s.sources}</td><td>{s.healthy}</td><td className={s.failing ? "urgent" : ""}>{s.failing}</td><td>{(s.jobs ?? 0).toLocaleString()}</td><td>{ago(s.last_success)}</td>
            <td><button className="btn" disabled={busy} onClick={() => reload({ scope: "source", source: s.ats }, `Reload ${s.ats}`)}>Reload</button></td></tr>))}</tbody></table>

      <h2>Problems</h2>
      {!ov.problems.length ? <p className="muted">Nothing failing.</p> : (
        <table><thead><tr><th>Company</th><th>Source</th><th>State</th><th>Failures</th><th>Last error</th><th>Next try</th><th /></tr></thead>
          <tbody>{ov.problems.map((p) => (
            <tr key={p.key}><td>{p.name}</td><td>{p.ats}</td><td>{p.quarantined ? "quarantined" : "retrying"}</td><td>{p.consecutive_failures}</td><td className="small">{p.last_error}</td>
              <td>{new Date(p.next_attempt) > new Date() ? `in ${Math.max(1, Math.round((+new Date(p.next_attempt) - Date.now()) / 60000))}m` : "due"}</td>
              <td><button className="btn" disabled={busy} onClick={() => reload({ scope: "company", company: p.key }, p.name)}>Retry</button></td></tr>))}</tbody></table>)}
    </div>
  );
}
