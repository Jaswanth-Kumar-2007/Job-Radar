"use client";
import { useCallback, useEffect, useState } from "react";
import RunLoader from "@/components/RunLoader";
import { ago } from "@/lib/format";
import { UsersTab, CompaniesTab, JobsTab } from "@/components/AdminTables";
import { ReportTab } from "@/components/AdminReport";

type Src = { ats: string; sources: number; healthy: number; failing: number; jobs: number | null; last_success: string | null };
type Prob = { key: string; name: string; ats: string; quarantined: boolean; consecutive_failures: number; last_error: string | null; last_success: string | null; next_attempt: string };
type Last = { at: string; closedByDeadline: number; closedStale: number; deletedClosed: number; deletedByAge: number; forgotten: number };
type Ret = {
  policy: { maxAgeDays: number; tombstoneDays: number; expiredGraceDays: number; closedKeepDays: number; staleDays: number };
  jobs: { total: number; open: number; closed: number; with_deadline: number; closing_7d: number; oldest_seen: string | null; newest_seen: string | null } | null;
  age: { due_now: number; next_7d: number; next_8_14d: number; next_15_30d: number } | null;
  tombstones: number | null; jobsDatabaseBytes: number | null; lastCleanup: Last | null;
  storage?: { mb: number; reusableMb: number; limitMb: number; pct: number; level: "ok" | "watch" | "tight" | "full" } | null;
};
type Ov = { worker: { alive: boolean; lastHeartbeat: string | null }; summary: { total: number; healthy: number; retrying: number; quarantined: number; pending: number }; problems: Prob[]; sources: Src[]; dueNow: number; nextFetch: string | null; users: number; db: { using: string; users?: string; jobs?: string; split?: boolean; lastError: string | null }; retention: Ret; canDispatch: boolean; lastRun: string | null };

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString();
const mb = (b: number | null) => (b == null ? "n/a" : b > 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`);
const inFuture = (s: string | null) => {
  if (!s) return "n/a";
  const m = Math.round((+new Date(s) - Date.now()) / 60000);
  return m <= 0 ? "at the next check (within 12 hours)" : m < 60 ? `in ${m} min` : m < 2880 ? `in about ${Math.round(m / 60)} hours` : `in about ${Math.round(m / 1440)} days`;
};
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "n/a");

export default function AdminPanel() {
  const [ov, setOv] = useState<Ov | null>(null), [err, setErr] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false), [tab, setTab] = useState<"overview" | "users" | "companies" | "jobs" | "report">("overview");
  const load = useCallback(() => fetch("/api/admin/overview", { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error((await r.json()).error ?? "Failed"); return r.json(); }).then((j) => { setOv(j); setErr(null); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  async function post(url: string, body: object, done: (j: Record<string, unknown>) => string, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true); setMsg(null);
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setMsg(r?.ok ? done(j) : `Failed: ${(j as { error?: string }).error ?? "server unreachable"}`);
    setBusy(false); load();
  }
  const fetchNow = (body: object, label: string, confirmText?: string) => post("/api/admin/reload", body, (j) =>
    `${label}: ${j.queued} source(s) marked due. ` + (j.dispatched === true ? "The scraper workflow was started on GitHub just now; results appear within a few minutes."
      : j.dispatched === false ? "GitHub did not accept the start request (check GITHUB_DISPATCH_TOKEN); the next scheduled run will pick them up."
      : "The check that runs every 12 hours will start it (set GITHUB_REPO and GITHUB_DISPATCH_TOKEN on Vercel to start it instantly)."), confirmText);
  const cleanNow = () => post("/api/admin/cleanup", {}, (j) => { const r = j.result as Last; return `Cleanup done: ${r.closedByDeadline + r.closedStale} closed, ${r.deletedClosed} closed jobs deleted, ${r.deletedByAge} deleted for age, ${r.forgotten} old removals forgotten.`; });

  if (err) return <div className="banner warn">{err}</div>;
  if (!ov) return <RunLoader label="Loading admin data…" />;
  const R = ov.retention, P = R.policy;
  return (
    <div className="admin">
      <h1>Admin</h1>
      <div className="tabs" role="tablist" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0 16px" }}>
        {(["overview", "users", "companies", "jobs", "report"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={"btn" + (tab === t ? " primary" : "")} onClick={() => setTab(t)}>{t === "report" ? "Weekly report" : t[0].toUpperCase() + t.slice(1)}</button>))}
      </div>
      {tab === "users" && <UsersTab />}
      {tab === "companies" && <CompaniesTab />}
      {tab === "jobs" && <JobsTab />}
      {tab === "report" && <ReportTab />}
      {tab === "overview" && <>
      <div className="stats">
        <div className="stat"><b>{ov.worker.alive ? "Fetching now" : "Idle"}</b><span>scraper · last run {ago(ov.lastRun ?? ov.worker.lastHeartbeat)} · next fetch {inFuture(ov.nextFetch)}</span></div>
        <div className="stat"><b>{ov.summary.healthy} / {ov.summary.total}</b><span>companies fetched OK (details on the Companies tab)</span></div>
        <div className="stat"><b>{ov.summary.retrying + ov.summary.quarantined}</b><span>companies failed (retrying or quarantined)</span></div>
        <div className="stat"><b>{n(ov.dueNow)}</b><span>due for fetch right now</span></div>
        <div className="stat"><b>{ov.db.using === "primary" ? "Primary" : "Fallback"}</b><span>{ov.db.split ? `jobs: ${ov.db.jobs}, accounts: ${ov.db.users}` : "database in use"}{ov.db.lastError ? ` · ${ov.db.lastError.slice(0, 36)}` : ""}</span></div>
        <div className="stat"><b>{n(ov.users)}</b><span>users</span></div>
      </div>

      <div className="card">
        <h2>Fetch data now</h2>
        <p className="muted small">Companies are fetched automatically about once a week. Use this only when you want fresh data sooner. It marks them as due and starts the scraper, which respects each site’s rate limits, so fetching everything takes a while.</p>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          <button className="btn primary" disabled={busy} onClick={() => fetchNow({ scope: "all" }, "Fetch all", "Fetch every source now? It can take up to an hour.")}>Fetch data now</button>
          <button className="btn" disabled={busy} onClick={() => fetchNow({ scope: "failing" }, "Retry failing")}>Retry failing only</button>
          <span className="muted small">Last full scraper run: {ov.lastRun ? ago(ov.lastRun) : "never"}.</span>
          <span className="muted small">Automatic: a check on GitHub runs every 12 hours and starts a fetch when companies are due (once a week, or 11 hours after a failure). If GitHub skips it and no run succeeded for 8 days, or a run failed and 12 hours passed, the keep-alive link (Vercel daily cron, and cron-job.org every hour) starts it.</span>
          {!ov.canDispatch && <span className="muted small">Instant start is off: add GITHUB_REPO and GITHUB_DISPATCH_TOKEN on Vercel. Until then a manual fetch waits for the next 12-hour check.</span>}
        </div>
        {msg && <p className="ok">{msg}</p>}
      </div>

      <div className="card">
        <h2>Data retention</h2>
        <p className="muted small">How long jobs stay in the database. Jobs a user saved or applied to are never deleted.</p>
        <ul className="rules">
          <li><b>Deadline passed:</b> hidden immediately, deleted {P.expiredGraceDays} days later, never re-added.</li>
          <li><b>Employer removed it</b> (or not seen for {P.staleDays} days): hidden, deleted {P.closedKeepDays} days after it was last seen.</li>
          <li><b>Maximum age:</b> {P.maxAgeDays > 0
            ? <>a job is removed <b>{P.maxAgeDays} days</b> after we first discovered it, even if it is still listed. Its id is remembered for {P.tombstoneDays} days so it does not return as “new”.</>
            : <>off (jobs stay while the employer lists them). Set <code>JOB_MAX_AGE_DAYS</code> to turn it on.</>}</li>
        </ul>
        <div className="stats" style={{ marginTop: 12 }}>
          <div className="stat"><b>{n(R.jobs?.open)}</b><span>open jobs</span></div>
          <div className="stat"><b>{n(R.jobs?.closed)}</b><span>closed, waiting to be deleted</span></div>
          <div className="stat"><b>{n(R.jobs?.with_deadline)}</b><span>open with a real deadline</span></div>
          <div className="stat"><b>{n(R.jobs?.closing_7d)}</b><span>closing in the next 7 days</span></div>
          <div className="stat"><b className={R.storage && R.storage.level !== "ok" && R.storage.level !== "watch" ? "urgent" : ""}>{mb(R.jobsDatabaseBytes)}{R.storage ? ` (${R.storage.pct}%)` : ""}</b><span>jobs database size{R.storage ? ` of ${R.storage.limitMb} MB` : ""}{R.storage?.level === "tight" ? " - stricter cleanup is on" : R.storage?.level === "full" ? " - almost full, cleanup is at its strictest" : ""}</span></div>
          <div className="stat"><b>{n(R.tombstones)}</b><span>removed ids remembered</span></div>
        </div>
        {R.age && (
          <>
            <h3 style={{ marginTop: 16 }}>Removal forecast (max age {P.maxAgeDays} days)</h3>
            <table><thead><tr><th>When</th><th>Open jobs that will be removed</th></tr></thead><tbody>
              <tr><td>Already past the age limit (next cleanup)</td><td className={R.age.due_now ? "urgent" : ""}>{n(R.age.due_now)}</td></tr>
              <tr><td>Within the next 7 days</td><td>{n(R.age.next_7d)}</td></tr>
              <tr><td>In 8–14 days</td><td>{n(R.age.next_8_14d)}</td></tr>
              <tr><td>In 15–30 days</td><td>{n(R.age.next_15_30d)}</td></tr>
            </tbody></table>
            <p className="muted small">Oldest open job was discovered {day(R.jobs?.oldest_seen ?? null)}. Jobs found in the very first scrape all expire together, so a large drop on that date is expected.</p>
          </>
        )}
        <p className="small" style={{ marginTop: 10 }}>
          {R.lastCleanup
            ? <>Last cleanup {ago(R.lastCleanup.at)}: closed {R.lastCleanup.closedByDeadline + R.lastCleanup.closedStale}, deleted {R.lastCleanup.deletedClosed} closed + {R.lastCleanup.deletedByAge} past max age, forgot {R.lastCleanup.forgotten} old removals.</>
            : "No cleanup has run yet. It runs at the end of every scraper run."}
        </p>
        <button className="btn" disabled={busy} onClick={cleanNow}>Run cleanup now</button>
      </div>

      <h2>Sources</h2>
      <table><thead><tr><th>Source</th><th>Companies</th><th>Healthy</th><th>Failing</th><th>Jobs</th><th>Last success</th><th /></tr></thead>
        <tbody>{ov.sources.map((s) => (
          <tr key={s.ats}><td>{s.ats}</td><td>{s.sources}</td><td>{s.healthy}</td><td className={s.failing ? "urgent" : ""}>{s.failing}</td><td>{n(s.jobs)}</td><td>{ago(s.last_success)}</td>
            <td><button className="btn" disabled={busy} onClick={() => fetchNow({ scope: "source", source: s.ats }, `Fetch ${s.ats}`)}>Fetch</button></td></tr>))}</tbody></table>

      <h2>Problems</h2>
      {!ov.problems.length ? <p className="muted">Nothing failing.</p> : (
        <table><thead><tr><th>Company</th><th>Source</th><th>State</th><th>Failures</th><th>Last error</th><th>Next try</th><th /></tr></thead>
          <tbody>{ov.problems.map((p) => (
            <tr key={p.key}><td>{p.name}</td><td>{p.ats}</td><td>{p.quarantined ? "quarantined" : "retrying"}</td><td>{p.consecutive_failures}</td><td className="small">{p.last_error}</td>
              <td>first in the next pass</td>
              <td><button className="btn" disabled={busy} onClick={() => fetchNow({ scope: "company", company: p.key }, p.name)}>Retry</button></td></tr>))}</tbody></table>)}
    </>}
    </div>
  );
}
