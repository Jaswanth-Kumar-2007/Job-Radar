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
  return { data, err, busy, act, page, setPage };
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

type C = { key: string; name: string; ats: string; enabled: boolean; quarantined: boolean; consecutive_failures: number; last_error: string | null; last_success: string | null; next_attempt: string; job_count: number; website: string | null };
export function CompaniesTab() {
  const [q, setQ] = useState(""), [ats, setAts] = useState(""), [state, setState] = useState("all");
  const { data, err, busy, act, page, setPage } = useList<{ companies: C[]; ats: { ats: string; n: number }[] }>("/api/admin/companies", { q, ats, state });
  const status = (c: C) => (!c.enabled ? "disabled" : c.quarantined ? "quarantined" : c.consecutive_failures > 0 ? "retrying" : c.last_success ? "healthy" : "not fetched yet");
  return (
    <div className="card">
      <h2>Companies</h2>
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <input className="input" placeholder="Search company" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 260 }} />
        <select className="input" value={ats} onChange={(e) => setAts(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="">All sources</option>{data?.ats.map((a) => <option key={a.ats} value={a.ats}>{a.ats} ({a.n})</option>)}
        </select>
        <select className="input" value={state} onChange={(e) => setState(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="all">Any state</option><option value="healthy">Healthy</option><option value="failing">Retrying</option><option value="quarantined">Quarantined</option><option value="disabled">Disabled</option>
        </select>
      </div>
      {err && <p className="banner warn">{err}</p>}
      {!data ? <p className="muted">Loading…</p> : (
        <>
          <table><thead><tr><th>Company</th><th>Source</th><th>Jobs</th><th>State</th><th>Last success</th><th>Last error</th><th /></tr></thead>
            <tbody>{data.companies.map((c) => (
              <tr key={c.key}>
                <td>{c.website ? <a href={c.website} target="_blank" rel="noreferrer">{c.name}</a> : c.name}</td><td>{c.ats}</td><td>{n(c.job_count)}</td>
                <td className={c.quarantined || c.consecutive_failures > 0 ? "urgent" : ""}>{status(c)}</td><td>{c.last_success ? ago(c.last_success) : "never"}</td><td className="small">{c.last_error ?? ""}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  <button className="btn" disabled={busy || !c.enabled} onClick={() => act({ action: "retry", key: c.key })}>Fetch now</button>{" "}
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
