"use client";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/format";

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString();
const day = (s: string | null) => (s ? new Date(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "never");

/** Shared list behaviour: search box, optional filters, paging, and a refetch after every action. */
function useList<T>(url: string, params: Record<string, string>) {
  const [page, setPage] = useState(0), [data, setData] = useState<{ total: number; pageSize: number } & T | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const key = JSON.stringify(params);
  useEffect(() => setPage(0), [key]);
  const load = useCallback(() => {
    const qs = new URLSearchParams({ ...params, page: String(page) });
    return fetch(`${url}?${qs}`, { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Failed"); setData(j); setErr(null); }).catch((e) => setErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key, page]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  async function act(body: object, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r?.ok) setErr((j as { error?: string }).error ?? "Server unreachable"); else setErr(null);
    setBusy(false); load();
  }
  return { data, err, busy, act, page, setPage, load };
}
function Pager({ page, setPage, total, size }: { page: number; setPage: (p: number) => void; total: number; size: number }) {
  const last = Math.max(0, Math.ceil(total / size) - 1);
  return (
    <div className="row small" style={{ gap: 10, marginTop: 10, alignItems: "center" }}>
      <button className="btn" disabled={page <= 0} onClick={() => setPage(page - 1)}>Previous</button>
      <span className="muted">Page {page + 1} of {last + 1} · {n(total)} total</span>
      <button className="btn" disabled={page >= last} onClick={() => setPage(page + 1)}>Next</button>
    </div>
  );
}

type U = { id: number; email: string; name: string | null; created_at: string; last_login: string | null; is_admin: boolean; envAdmin: boolean; saved: number; applied: number; follows: number };
export function UsersTab() {
  const [q, setQ] = useState("");
  const { data, err, busy, act, page, setPage } = useList<{ users: U[] }>("/api/admin/users", { q });
  return (
    <div className="card">
      <h2>Users</h2>
      <input className="input" placeholder="Search by email or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360 }} />
      {err && <p className="banner warn">{err}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <table><thead><tr><th>Email</th><th>Name</th><th>Joined</th><th>Last login</th><th>Saved</th><th>Applied</th><th>Follows</th><th>Role</th><th /></tr></thead>
            <tbody>{data.users.map((u) => (
              <tr key={u.id}>
                <td>{u.email}</td><td>{u.name ?? ""}</td><td>{day(u.created_at)}</td><td>{u.last_login ? ago(u.last_login) : "never"}</td>
                <td>{u.saved}</td><td>{u.applied}</td><td>{u.follows}</td>
                <td>{u.is_admin || u.envAdmin ? <b>admin</b> : "user"}{u.envAdmin ? " (env)" : ""}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {!u.envAdmin && <button className="btn" disabled={busy} onClick={() => act({ action: "setAdmin", id: u.id, value: !u.is_admin }, u.is_admin ? `Remove admin rights from ${u.email}?` : `Make ${u.email} an admin?`)}>{u.is_admin ? "Remove admin" : "Make admin"}</button>}{" "}
                  <button className="btn" disabled={busy} onClick={() => act({ action: "signOut", id: u.id }, `Sign ${u.email} out everywhere?`)}>Sign out</button>{" "}
                  <button className="btn" disabled={busy} onClick={() => act({ action: "delete", id: u.id }, `Delete ${u.email} and all their saved jobs, follows and notifications? This cannot be undone.`)}>Delete</button>
                </td>
              </tr>))}</tbody></table>
          <Pager page={page} setPage={setPage} total={data.total} size={data.pageSize} />
        </>)}
    </div>
  );
}

type Run = { run: string; startedAt: string; finishedAt: string; fetched: number; failed: number; rateLimited: number; jobsSeen: number; minutes: number; stoppedByTimeBudget: boolean; failures: { name: string; ats: string; error: string }[] };
type Sum = { total: number; healthy: number; failing: number; quarantined: number; never: number; disabled: number; fetched_7d: number; scanned: number; issue: number; not_scanned: number; not_possible: number };
type Plan = { weekNo: number; weekInCycle: number; kind: "full" | "leftover"; weekStart: string; nextWeekStart: string; coverStart: string };
const stamp = (s: string) => new Date(s).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Lists the companies a scraper run fetched OK. Loads on first open, with a filter box. */
function FetchedList({ run }: { run: string }) {
  const [rows, setRows] = useState<[string, string, number][] | null>(null), [err, setErr] = useState<string | null>(null), [f, setF] = useState("");
  const open = () => {
    if (rows) return;
    fetch(`/api/admin/companies?run=${encodeURIComponent(run)}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Failed"); setRows(j.fetched); })
      .catch((e) => setErr(e.message));
  };
  const shown = rows?.filter((x) => !f || x[0].toLowerCase().includes(f.toLowerCase()) || x[1].includes(f.toLowerCase())) ?? [];
  return (
    <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) open(); }}>
      <summary className="small">Show the companies fetched in this run</summary>
      {err ? <p className="banner warn">{err}</p> : !rows ? <p className="muted small">Loading…</p>
        : !rows.length ? <p className="muted small">No list was saved for this run (it ran before this feature existed). The next run will save one.</p>
        : (<>
          <input className="input" placeholder="Search in this run" value={f} onChange={(e) => setF(e.target.value)} style={{ maxWidth: 260, margin: "6px 0" }} />
          <p className="muted small">{n(shown.length)} of {n(rows.length)} companies{rows.length >= 3000 ? " (list is capped at 3,000)" : ""}. A company that is not here was not fetched in this run.</p>
          <div style={{ maxHeight: 320, overflow: "auto" }}>
            <table><thead><tr><th>Company</th><th>Source</th><th>Jobs</th></tr></thead>
              <tbody>{shown.map((x, i) => <tr key={i}><td>{x[0]}</td><td>{x[1]}</td><td>{n(x[2])}</td></tr>)}</tbody></table></div></>)}
    </details>);
}

type C = { not_possible: string | null; scan_state: "scanned" | "issue" | "not-scanned" | "not-possible"; key: string; name: string; ats: string; enabled: boolean; quarantined: boolean; consecutive_failures: number; last_error: string | null; last_success: string | null; next_attempt: string; job_count: number; website: string | null };
export function CompaniesTab() {
  const [q, setQ] = useState(""), [ats, setAts] = useState(""), [state, setState] = useState("all");
  const { data, err, busy, act, page, setPage, load } = useList<{ companies: C[]; ats: { ats: string; n: number }[]; summary: Sum; runs: Run[]; plan: Plan | null; lastRound: { finishedAt: string; fetched: number; scanned: number; tracked: number; issues: number; notPossible: number; openJobs: number; nextScan: string } | null }>("/api/admin/companies", { q, ats, state });
  const [msg, setMsg] = useState<string | null>(null), [starting, setStarting] = useState(false);
  async function fetchNow(scope: "all" | "failing" | "company", company?: string) {
    if (scope === "all" && !confirm("Fetch every company now? It can take up to an hour.")) return;
    setStarting(true); setMsg(null);
    const r = await fetch("/api/admin/reload", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope, company }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setMsg(r?.ok
      ? (scope === "company" ? "Marked due. It is fetched when the next scraper run reaches it, not instantly: open \"Show the companies fetched in this run\" after the run to confirm. " : `${j.queued} companies marked due. `) + (j.dispatched === true ? "The fetch was started on GitHub; results appear here within a few minutes."
        : j.dispatched === false ? "GitHub did not accept the start request (check GITHUB_DISPATCH_TOKEN). The check that runs every 12 hours will start it."
        : "The check that runs every 12 hours will start it. Set GITHUB_REPO and GITHUB_DISPATCH_TOKEN on Vercel to start it instantly.")
      : `Failed: ${(j as { error?: string }).error ?? "server unreachable"}`);
    setStarting(false); load();
  }
  const last = data?.runs[0], sm = data?.summary;
  const tile = (value: number | undefined, label: string, filter: string, bad = false) => (
    <div className="stat" role="button" tabIndex={0} style={{ cursor: "pointer", outline: state === filter ? "2px solid currentColor" : undefined }} title="Show these companies"
      onClick={() => setState(state === filter ? "all" : filter)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") setState(state === filter ? "all" : filter); }}>
      <b className={bad && value ? "urgent" : ""}>{n(value)}</b><span>{label}</span></div>);
  // Per company, for this scan round: scanned OK / issue (the real error is shown) / not scanned at all (never reached, or left off by the time limit).
  const status = (c: C) => (!c.enabled ? "disabled" : c.scan_state === "not-possible" ? "not possible" : c.scan_state === "issue" ? (c.quarantined ? "issue (set aside)" : "issue: tried first next pass") : c.scan_state === "scanned" ? "scanned OK" : c.last_success ? "not scanned this round" : "not scanned at all yet");
  const pl = data?.plan;
  return (
    <div className="card">
      <h2>Companies</h2>
      <p className="muted small">One scan round per week, repeating every 4 weeks: weeks 1 and 3 scan every company that is still due, weeks 2 and 4 only finish what the week before did not get done (the ones with an issue first). A company with an issue is not retried the same week. To fetch sooner, use the buttons below.</p>
      {pl && <p className="small"><b>Week {pl.weekInCycle} of 4</b> (scan round {pl.weekNo}, {pl.kind === "full" ? "full pass" : "leftover pass"}). This round started {day(pl.weekStart)}; the next one starts {day(pl.nextWeekStart)}.</p>}
      {data?.lastRound && <p className="small">Logbook: the last scan run finished {day(data.lastRound.finishedAt)} and fetched <b>{n(data.lastRound.fetched)}</b> companies ({n(data.lastRound.scanned)} of {n(data.lastRound.tracked)} scanned this round, {n(data.lastRound.issues)} with an issue, {n(data.lastRound.notPossible)} not possible). {n(data.lastRound.openJobs)} open jobs. Next scan: {day(data.lastRound.nextScan)}. The same lines are in LOGBOOK.md on GitHub.</p>}
      {sm && (
        <div className="stats">
          {tile(sm.scanned, "scanned OK this round", "scanned")}
          {tile(sm.issue, "issue (see the error)", "issue", true)}
          {tile(sm.not_scanned, "not scanned this round", "not-scanned")}
          {tile(sm.not_possible, "not possible (no public feed)", "not-possible")}
          {tile(sm.quarantined, "quarantined (set aside)", "quarantined", true)}
          {tile(sm.disabled, "disabled", "disabled")}
          <div className="stat"><b>{n(sm.fetched_7d)}</b><span>fetched in the last 7 days (of {n(sm.total)})</span></div>
        </div>)}
      <div className="card" style={{ margin: "12px 0" }}>
        <h3>Last fetch run</h3>
        {!data ? <p className="muted small">Loading…</p> : !last
          ? <p className="muted small">No run has been recorded yet. The numbers appear here after the next fetch.</p>
          : <p>Finished {ago(last.finishedAt)} ({stamp(last.startedAt)}, took {last.minutes} min): <b>{n(last.fetched)}</b> companies fetched, <b className={last.failed ? "urgent" : ""}>{n(last.failed)}</b> failed{last.rateLimited ? `, ${n(last.rateLimited)} asked us to slow down (tried again later)` : ""}. {n(last.jobsSeen)} jobs seen.
              {last.stoppedByTimeBudget ? " It stopped at its time limit; what is left continues at the next check." : ""}</p>}
        {last && <FetchedList key={last.run} run={last.run} />}
        {!!last?.failures.length && (
          <details><summary className="small">Show the {last.failures.length} that did not work in that run</summary>
            <table><thead><tr><th>Company</th><th>Source</th><th>What went wrong</th></tr></thead>
              <tbody>{last.failures.map((f, i) => <tr key={i}><td>{f.name}</td><td>{f.ats}</td><td className="small">{f.error}</td></tr>)}</tbody></table></details>)}
        {(data?.runs.length ?? 0) > 1 && (
          <details><summary className="small">Earlier runs</summary>
            <table><thead><tr><th>Started</th><th>Fetched</th><th>Failed</th><th>Slowed down</th><th>Jobs seen</th><th>Minutes</th></tr></thead>
              <tbody>{data!.runs.map((r) => <tr key={r.run}><td>{stamp(r.startedAt)}</td><td>{n(r.fetched)}</td><td className={r.failed ? "urgent" : ""}>{n(r.failed)}</td><td>{n(r.rateLimited)}</td><td>{n(r.jobsSeen)}</td><td>{r.minutes}</td></tr>)}</tbody></table>
            {data!.runs.slice(1).map((r) => <div key={r.run} className="small"><b>{stamp(r.startedAt)}</b><FetchedList run={r.run} /></div>)}</details>)}
        <div className="row" style={{ gap: 10, flexWrap: "wrap", marginTop: 8 }}>
          <button className="btn primary" disabled={starting} onClick={() => fetchNow("all")}>Fetch all now</button>
          <button className="btn" disabled={starting || !sm?.failing} onClick={() => fetchNow("failing")}>Retry the failed ones now</button>
        </div>
        {msg && <p className="ok small">{msg}</p>}
      </div>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <input className="input" placeholder="Search company" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
        <select className="input" value={ats} onChange={(e) => setAts(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="">All sources</option>{data?.ats.map((a) => <option key={a.ats} value={a.ats}>{a.ats} ({a.n})</option>)}
        </select>
        <select className="input" value={state} onChange={(e) => setState(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="all">Any state</option><option value="scanned">Scanned OK this round</option><option value="issue">Issue (error shown)</option><option value="not-scanned">Not scanned this round</option><option value="not-possible">Not possible</option><option value="quarantined">Quarantined</option><option value="disabled">Disabled</option>
        </select>
      </div>
      {err && <p className="banner warn">{err}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <table><thead><tr><th>Company</th><th>Source</th><th>Jobs</th><th>State</th><th>Last success</th><th>Last error</th><th /></tr></thead>
            <tbody>{data.companies.map((c) => (
              <tr key={c.key}>
                <td>{c.website ? <a href={c.website} target="_blank" rel="noreferrer">{c.name}</a> : c.name}</td><td>{c.ats}</td><td>{n(c.job_count)}</td>
                <td className={c.scan_state === "issue" ? "urgent" : ""}>{status(c)}</td><td>{c.last_success ? ago(c.last_success) : "never"}</td><td className="small">{c.not_possible ? `not possible: ${c.not_possible}` : c.last_error ?? (c.enabled && c.scan_state === "not-scanned" ? "none, not reached yet" : "")}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn" disabled={busy || !c.enabled} onClick={() => fetchNow("company", c.key)}>Fetch now</button>{" "}
                  <button className="btn" disabled={busy} onClick={() => act({ action: c.enabled ? "disable" : "enable", key: c.key })}>{c.enabled ? "Disable" : "Enable"}</button>
                </td>
              </tr>))}</tbody></table>
          <Pager page={page} setPage={setPage} total={data.total} size={data.pageSize} />
        </>)}
    </div>
  );
}

type J = { id: string; title: string; company: string; location: string | null; status: string; url: string; first_seen: string; last_seen: string; deadline: string | null };
export function JobsTab() {
  const [q, setQ] = useState(""), [status, setStatus] = useState("all");
  const { data, err, busy, act, page, setPage } = useList<{ jobs: J[] }>("/api/admin/jobs", { q, status });
  return (
    <div className="card">
      <h2>Jobs</h2>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <input className="input" placeholder="Search title or company" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 320 }} />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 160 }}>
          <option value="all">Any status</option><option value="open">Open</option><option value="closed">Closed</option>
        </select>
      </div>
      {err && <p className="banner warn">{err}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <table><thead><tr><th>Title</th><th>Company</th><th>Location</th><th>Status</th><th>Found</th><th>Deadline</th><th /></tr></thead>
            <tbody>{data.jobs.map((j) => (
              <tr key={j.id}>
                <td><a href={j.url} target="_blank" rel="noreferrer">{j.title}</a></td><td>{j.company}</td><td className="small">{j.location ?? ""}</td><td>{j.status}</td><td>{day(j.first_seen)}</td><td>{j.deadline ? day(j.deadline) : ""}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn" disabled={busy} onClick={() => act({ action: j.status === "open" ? "close" : "reopen", id: j.id })}>{j.status === "open" ? "Close" : "Reopen"}</button>{" "}
                  <button className="btn" disabled={busy} onClick={() => act({ action: "delete", id: j.id }, `Delete “${j.title}”? It will not be added back by the scraper.`)}>Delete</button>
                </td>
              </tr>))}</tbody></table>
          <Pager page={page} setPage={setPage} total={data.total} size={data.pageSize} />
        </>)}
    </div>
  );
}
