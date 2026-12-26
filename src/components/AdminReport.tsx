"use client";
import { useEffect, useState } from "react";

type Co = { key: string; name: string };
type Saved = { settings: { enabled: boolean; to: string[]; companies: string[]; skills: string[]; lastSentAt?: string | null }; companies: Co[]; emailReady: boolean };

/** Admin tab: choose the companies and skills for the weekly email report, who receives it, and send one now. */
export function ReportTab() {
  const [d, setD] = useState<Saved | null>(null), [err, setErr] = useState<string | null>(null), [msg, setMsg] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [to, setTo] = useState(""), [skills, setSkills] = useState(""), [enabled, setEnabled] = useState(true), [picked, setPicked] = useState<Co[]>([]);
  const [q, setQ] = useState(""), [found, setFound] = useState<Co[]>([]);

  useEffect(() => {
    fetch("/api/admin/report", { cache: "no-store" }).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Failed"); return j as Saved; })
      .then((j) => { setD(j); setTo(j.settings.to.join(", ")); setSkills(j.settings.skills.join(", ")); setEnabled(j.settings.enabled); setPicked(j.companies); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => fetch(`/api/admin/companies?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" }).then((r) => r.json()).then((j) => setFound((j.companies ?? []).slice(0, 8))).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);

  const list = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/admin/report", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, to: list(to), skills: list(skills), companies: picked.map((c) => c.key) }) }).catch(() => null);
    setBusy(false); setMsg(r?.ok ? "Saved." : "Could not save."); 
  }
  async function sendNow() {
    setBusy(true); setMsg(null);
    await save();
    const r = await fetch("/api/admin/report", { method: "POST" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    setBusy(false); setMsg(j?.message ?? "Could not send.");
  }
  if (err) return <p className="muted">{err}</p>;
  if (!d) return <p className="muted">Loading…</p>;
  return (
    <section>
      <p className="muted small">Once a week, after the scan round, Job Radar emails the new jobs of the companies you pick below. Add skills to receive only jobs that mention them. {d.emailReady ? "" : "Email is not set up yet: add RESEND_API_KEY and EMAIL_FROM."}</p>
      <label className="small"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Send the weekly report</label>
      <div style={{ margin: "10px 0" }}><label className="small">Send to (comma separated)</label><br />
        <input aria-label="Report recipients" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: "100%", maxWidth: 480 }} placeholder="you@example.com" /></div>
      <div style={{ margin: "10px 0" }}><label className="small">Skills (comma separated, leave empty for every new job)</label><br />
        <input aria-label="Required skills" value={skills} onChange={(e) => setSkills(e.target.value)} style={{ width: "100%", maxWidth: 480 }} placeholder="python, react, sql" /></div>
      <div style={{ margin: "10px 0" }}><label className="small">Companies ({picked.length} chosen)</label><br />
        <input aria-label="Search companies" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", maxWidth: 480 }} placeholder="Type a company name" />
        {found.length > 0 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>{found.filter((f) => !picked.some((p) => p.key === f.key)).map((f) => <button key={f.key} className="btn" onClick={() => { setPicked([...picked, { key: f.key, name: f.name }]); setQ(""); }}>+ {f.name}</button>)}</div>}
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>{picked.map((p) => <button key={p.key} className="btn primary" title="Remove" onClick={() => setPicked(picked.filter((x) => x.key !== p.key))}>{p.name} ×</button>)}</div>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button className="btn primary" disabled={busy} onClick={save}>Save</button>
        <button className="btn" disabled={busy || !picked.length} onClick={sendNow}>Send a report now</button>
        {msg && <span className="small" role="status">{msg}</span>}
        {d.settings.lastSentAt && <span className="muted small">Last sent {new Date(d.settings.lastSentAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</span>}
      </div>
    </section>
  );
}
